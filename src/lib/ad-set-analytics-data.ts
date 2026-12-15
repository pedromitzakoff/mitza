import type { createClient as createSupabaseClient } from "./supabase/server";
import { requireQueryToleratingMissingColumn } from "./require-query";
import { dedupeRowsByProviderPreference, getMetaImportSourceProviderMap } from "./granular-provider-dedup";
import type { AdSetDailyMetricRow } from "./ad-set-analytics";
import type { PerformanceGoal } from "./performance-goals";
import type { TrafficChannel } from "./traffic-channels";

type Supabase = Awaited<ReturnType<typeof createSupabaseClient>>;

/**
 * Leitura de `ad_set_daily_metrics` pra UM cliente + período — sem nenhuma
 * agregação aqui (isso é sempre `lib/ad-set-analytics.ts`, puro e testável
 * sem Supabase). Cliente sem nenhuma fonte com `ad_set_name_column`
 * configurado simplesmente nunca tem linha nesta tabela — devolve `[]`,
 * nunca um erro (ausência de configuração não é falha de infraestrutura,
 * mesmo critério de `getCampaignDailyMetricsForPeriod`/
 * `getAdCreativeDailyMetricsForPeriod`).
 *
 * `agendamentos` é lido com `requireQueryToleratingMissingColumn`
 * — a coluna só existe depois que `supabase/agendamentos.sql`
 * rodar manualmente; antes disso, a mesma consulta é repetida sem essa
 * coluna, e cada linha recebe `schedules: null` (ausência de dado, nunca
 * um erro que derrubaria a tela).
 *
 * Migração Stract -> Meta API direta: ver dedup em `getCampaignDailyMetricsForPeriod`
 * (`lib/campaign-analytics-data.ts`) — mesma lógica, mesma função compartilhada
 * (`lib/granular-provider-dedup.ts`).
 */
export async function getAdSetDailyMetricsForPeriod(
  supabase: Supabase,
  clientId: string,
  period: { start: string; end: string },
): Promise<AdSetDailyMetricRow[]> {
  const [result, sourceById] = await Promise.all([
    requireQueryToleratingMissingColumn(
      supabase
        .from("ad_set_daily_metrics")
        .select(
          "date, channel, campaign_name, campaign_id, ad_set_name, spend, impressions, reach, clicks, link_clicks, agendamentos, result_type, result_count, revenue, import_source_id",
        )
        .eq("client_id", clientId)
        .gte("date", period.start)
        .lte("date", period.end),
      () =>
        supabase
          .from("ad_set_daily_metrics")
          .select(
            "date, channel, campaign_name, campaign_id, ad_set_name, spend, impressions, reach, clicks, link_clicks, result_type, result_count, revenue, import_source_id",
          )
          .eq("client_id", clientId)
          .gte("date", period.start)
          .lte("date", period.end),
      "agendamentos",
      "ad_set_daily_metrics:period",
    ),
    getMetaImportSourceProviderMap(supabase, clientId),
  ]);

  // Branches mantidas 100% separadas — ver comentário em
  // `getCampaignDailyMetricsForPeriod` (`lib/campaign-analytics-data.ts`).
  if (result.usedFallback) {
    const dedupedRows = dedupeRowsByProviderPreference(result.rows, (row) => row.import_source_id, (row) => row.date, sourceById);
    return dedupedRows.map((row) => ({
      date: row.date,
      channel: row.channel as TrafficChannel,
      campaignName: row.campaign_name,
      campaignId: row.campaign_id,
      adSetName: row.ad_set_name,
      spend: row.spend,
      impressions: row.impressions,
      reach: row.reach,
      clicks: row.clicks,
      linkClicks: row.link_clicks,
      schedules: null,
      resultType: row.result_type as PerformanceGoal | null,
      resultCount: row.result_count,
      revenue: row.revenue,
    }));
  }

  const dedupedRows = dedupeRowsByProviderPreference(result.rows, (row) => row.import_source_id, (row) => row.date, sourceById);
  return dedupedRows.map((row) => ({
    date: row.date,
    channel: row.channel as TrafficChannel,
    campaignName: row.campaign_name,
    campaignId: row.campaign_id,
    adSetName: row.ad_set_name,
    spend: row.spend,
    impressions: row.impressions,
    reach: row.reach,
    clicks: row.clicks,
    linkClicks: row.link_clicks,
    schedules: row.agendamentos,
    resultType: row.result_type as PerformanceGoal | null,
    resultCount: row.result_count,
    revenue: row.revenue,
  }));
}
