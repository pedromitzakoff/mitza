import { createAdminClient } from "@/lib/supabase/admin";
import { fetchMetaApiInsightsForAccount } from "@/lib/meta-api-fetch";
import { ingestMetaApiPayload } from "@/lib/meta-api-ingest-run";
import { todayDateString } from "@/lib/today";

/** Janela deliberadamente curta (hoje + 2 dias anteriores) — a busca roda a
 * cada 5 minutos (`/api/cron/sync-meta-api`), então um histórico longo a
 * cada execução seria desperdício de cota da API da Meta sem necessidade:
 * o que muda a cada 5 minutos é o dia corrente (e, por atribuição tardia da
 * própria Meta, os 1-2 dias anteriores) — nunca o histórico completo. Mesma
 * ideia de "janela curta, re-escrita idempotente" já usada em outros syncs
 * (upsert pela mesma chave natural, nunca duplica linha). */
export const DIRECT_SYNC_WINDOW_DAYS = 3;

/** Janela que cobre a atribuição da Meta (7 dias após o clique): um
 * agendamento feito hoje é creditado ao dia do CLIQUE, até 7 dias atrás, e a
 * janela curta de 3 dias nunca regravaria esse dia. */
export const ATTRIBUTION_WINDOW_DAYS = 8;
/** De quanto em quanto tempo a janela longa roda, por conta. */
const ATTRIBUTION_REFRESH_HOURS = 6;

export function resolveSyncWindow(today: string, windowDays: number = DIRECT_SYNC_WINDOW_DAYS): { since: string; until: string } {
  const untilDate = new Date(`${today}T00:00:00Z`);
  const sinceDate = new Date(untilDate);
  sinceDate.setUTCDate(sinceDate.getUTCDate() - (windowDays - 1));
  return { since: sinceDate.toISOString().slice(0, 10), until: today };
}

export interface DirectSyncResult {
  accountId: string;
  outcome: "ok" | "unregistered_account" | "disabled_source" | "concurrent_run" | "error";
  rowsRead?: number;
  errorMessage?: string;
}

/**
 * Busca e grava, pra UMA conta, os insights da janela curta
 * (`resolveSyncWindow`) — equivalente direto a um POST de
 * `/api/n8n/meta-insights` pra essa conta, só que disparado pelo próprio
 * servidor da MITZA em vez de um workflow externo. Reaproveita
 * INTEGRALMENTE `ingestMetaApiPayload` (mesma validação/agregação/gravação
 * que o caminho n8n já usa) — nenhuma segunda implementação de gravação.
 * Nunca lança — erro vira `{ outcome: "error" }`, pro chamador (cron ou
 * ação manual) decidir o que fazer, nunca travar quem chama.
 */
export async function syncOneMetaApiAccount(accountId: string, windowDays: number = DIRECT_SYNC_WINDOW_DAYS): Promise<DirectSyncResult> {
  const { since, until } = resolveSyncWindow(todayDateString(), windowDays);
  const startedAt = new Date().toISOString();
  try {
    const rows = await fetchMetaApiInsightsForAccount(accountId, since, until).catch(async (error: unknown) => {
      // A coleta pode falhar antes de a ingestão criar data_sync_runs.
      try {
        await recordFetchFailure(accountId, startedAt, { since, until });
      } catch (recordError) {
        console.error("[meta-api-direct-sync] Falha ao registrar erro de coleta:", recordError);
      }
      throw error;
    });
    const outcome = await ingestMetaApiPayload({ accountId, rows }, { since, until });

    if (outcome.kind === "ok") {
      return { accountId, outcome: "ok", rowsRead: outcome.result.rowsRead };
    }
    return { accountId, outcome: outcome.kind };
  } catch (err) {
    console.error(`[meta-api-direct-sync] Falha ao sincronizar ${accountId}:`, err);
    return { accountId, outcome: "error", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

async function recordFetchFailure(accountId: string, startedAt: string, window: { since: string; until: string }) {
  const supabase = createAdminClient();
  const { data: source, error: sourceError } = await supabase.from("import_sources").select("id")
    .eq("provider", "meta_api").eq("external_account_id", accountId).eq("enabled", true).maybeSingle();
  if (sourceError) throw sourceError;
  if (!source) return;

  const { error } = await supabase.from("data_sync_runs").insert({
    import_source_id: source.id,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    status: "failed",
    requested_since: window.since,
    requested_until: window.until,
    error_message: "Falha ao consultar a Meta API antes da importação.",
  });
  if (error) throw error;
}

/**
 * Busca e grava, pra TODAS as contas registradas como fonte `meta_api`
 * ativa, os insights da janela curta — mesma função (`syncOneMetaApiAccount`)
 * aplicada por conta, nunca uma segunda implementação. Usada pelo cron
 * (`/api/cron/sync-meta-api`); `syncClientMetaApiSourcesAction`
 * (`meta-api-sync-actions.ts`) usa `syncOneMetaApiAccount` diretamente pro
 * botão "Sincronizar agora" de UM cliente.
 *
 * Nunca para no primeiro erro (mesma convenção de `syncAllClientsMetaSpend`,
 * `lib/meta-sync.ts`) — uma conta com problema (token expirado, rate limit,
 * conta desativada na Meta) não pode travar a atualização das outras.
 */
export async function syncAllMetaApiAccounts(): Promise<DirectSyncResult[]> {
  const supabase = createAdminClient();
  const { data: sources, error } = await supabase
    .from("import_sources")
    .select("external_account_id")
    .eq("provider", "meta_api")
    .eq("enabled", true);

  if (error) {
    throw new Error(error.message);
  }

  const accountIds = Array.from(new Set((sources ?? []).map((s) => s.external_account_id)));
  const results: DirectSyncResult[] = [];
  for (const accountId of accountIds) {
    results.push(await syncOneMetaApiAccount(accountId));
  }

  // Por último e no máximo UMA conta por execução: nunca atrasa a
  // sincronização normal das outras nem estoura o tempo do cron.
  const lateAccountId = await findAccountDueForAttributionRefresh();
  if (lateAccountId) results.push(await syncOneMetaApiAccount(lateAccountId, ATTRIBUTION_WINDOW_DAYS));
  return results;
}

/** Conta com agendamentos recentes cuja janela longa não roda há mais de
 * `ATTRIBUTION_REFRESH_HOURS`. Contas sem esse evento ficam só na janela
 * curta de sempre. Falha aqui nunca derruba o cron. */
async function findAccountDueForAttributionRefresh(): Promise<string | null> {
  const supabase = createAdminClient();
  const { since } = resolveSyncWindow(todayDateString(), ATTRIBUTION_WINDOW_DAYS);
  const { data: sources, error } = await supabase
    .from("import_sources")
    .select("id, external_account_id")
    .eq("provider", "meta_api")
    .eq("enabled", true);
  if (error) {
    console.error("[meta-api-direct-sync] Falha ao listar contas pra janela de atribuição:", error);
    return null;
  }

  const refreshedAfter = new Date(Date.now() - ATTRIBUTION_REFRESH_HOURS * 60 * 60 * 1000).toISOString();
  const { data: recentRuns, error: runsError } = await supabase
    .from("data_sync_runs")
    .select("import_source_id")
    .lte("requested_since", since)
    .gte("requested_until", since)
    // Qualquer status: uma tentativa que falhou também espera o intervalo,
    // senão a janela longa seria repetida a cada execução do cron.
    .gte("started_at", refreshedAfter);
  if (runsError) {
    console.error("[meta-api-direct-sync] Falha ao ler execuções da janela de atribuição:", runsError);
    return null;
  }
  const refreshed = new Set((recentRuns ?? []).map((run) => run.import_source_id));

  for (const source of sources ?? []) {
    if (refreshed.has(source.id)) continue;
    const { data: rows, error: rowsError } = await supabase
      .from("campaign_daily_metrics")
      .select("date")
      .eq("import_source_id", source.id)
      .gt("agendamentos", 0)
      .gte("date", since)
      .limit(1);
    if (rowsError) {
      console.error("[meta-api-direct-sync] Falha ao verificar agendamentos recentes:", rowsError);
      return null;
    }
    if (rows && rows.length > 0) return source.external_account_id;
  }
  return null;
}
