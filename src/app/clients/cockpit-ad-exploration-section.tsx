"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown, ExternalLink, SlidersHorizontal } from "lucide-react";
import { buildAdSetSummaries, type AdSetDailyMetricRow } from "@/lib/ad-set-analytics";
import { buildCreativeSummaries, type AdCreativeDailyMetricRow } from "@/lib/creative-analytics";
import { matchesNameFilter, type NameFilterMode } from "@/lib/performance-report/report-filter-recompute";
import type { PerformanceGoal } from "@/lib/performance-goals";
import {
  adSetSummaryToRow,
  buildExplorationColumns,
  buildExplorationTotals,
  creativeSummaryToRow,
  explorationSortValue,
  formatExplorationCell,
  goalsFromColumns,
  type ExplorationColumnId,
  type ExplorationRow,
} from "@/lib/meta-ads-dashboard/exploration-data";
import { updateExplorationColumnsAction } from "./exploration-columns-actions";

/**
 * MITZA ONE — Cockpit Único do Cliente, "Campanhas, conjuntos e anúncios"
 * (consolidação da antiga `clients/[id]/meta-ads/exploration-section.tsx`,
 * Etapa 2.4, pra dentro do Cockpit — restilizada com os tokens
 * `overview-*`/`brand`, mesma lógica/comportamento). Toda a exploração
 * continua na MESMA tela (nenhuma rota nova nem botão "Ver performance
 * completa").
 *
 * KOFF Analytics — "Refinamento de UX e filtros globais do Cockpit" (pedido
 * explícito do usuário, seção 3): "A navegação atual não está clara...
 * Permitir entrar diretamente em qualquer nível." As três abas
 * (Campanhas|Conjuntos|Anúncios) ficam SEMPRE visíveis — nunca mais
 * "Conjuntos"/"Anúncios" só aparecem depois de clicar numa campanha. Uma
 * campanha selecionada passa a ser um ESCOPO independente da aba ativa
 * (`selectedCampaign`): clicar numa linha de campanha ainda seleciona essa
 * campanha e leva pra "Conjuntos" (drill-down de sempre, preservado), mas
 * agora dá pra entrar direto em "Conjuntos"/"Anúncios" sem selecionar nada
 * — mostra os conjuntos/anúncios de TODAS as campanhas (reaproveitando
 * `buildAdSetSummaries`/`buildCreativeSummaries` sem filtro, que já
 * agregam entre campanhas e já retornam `campaignNames`), com a campanha
 * de cada linha indicada como legenda (`ExplorationRow.campaignNames`).
 * Um chip "Campanha: {nome} ×" (breadcrumb/filtro de contexto, pedido
 * explícito) aparece só enquanto o escopo está ativo e pode ser limpo sem
 * sair da aba.
 *
 * `ad_creative_daily_metrics` não tem `ad_set_id`/`ad_set_name`
 * (limitação documentada em
 * `docs/META_ADS_DASHBOARD_METRICS_GAP_ANALYSIS.md`, Gap C) — não existe
 * relação Conjunto→Anúncio pra drill-down (pedido explícito: "não inventar
 * relacionamentos inexistentes... mostrar uma limitação clara"), por isso
 * linhas de Conjuntos nunca são clicáveis e a aba Anúncios sempre mostra o
 * aviso da limitação quando escopada por campanha.
 */

export type ExplorationLevel = "campaigns" | "adsets" | "ads";

/** Seleção de colunas por nível, como vem do banco (`clients.exploration_columns_*`)
 * — `null` em qualquer nível = nunca configurado explicitamente, UI usa o
 * default (`defaultVisible: true`) daquele nível. */
export type StoredExplorationColumnsByLevel = Record<ExplorationLevel, string[] | null>;

function isExplorationColumnId(value: unknown, validIds: ExplorationColumnId[]): value is ExplorationColumnId {
  return typeof value === "string" && (validIds as string[]).includes(value);
}

function resolveStoredColumns(stored: string[] | null, validIds: ExplorationColumnId[]): ExplorationColumnId[] | null {
  if (!stored) return null;
  const valid = stored.filter((id): id is ExplorationColumnId => isExplorationColumnId(id, validIds));
  return valid.length > 0 ? valid : null;
}

function resolveColumnsByLevel(
  stored: StoredExplorationColumnsByLevel,
  columns: ReturnType<typeof buildExplorationColumns>,
): Record<ExplorationLevel, ExplorationColumnId[] | null> {
  const validIds = columns.map((col) => col.id);
  return {
    campaigns: resolveStoredColumns(stored.campaigns, validIds),
    adsets: resolveStoredColumns(stored.adsets, validIds),
    ads: resolveStoredColumns(stored.ads, validIds),
  };
}

type SortState = { columnId: ExplorationColumnId; direction: "asc" | "desc" } | null;

function sortRows(rows: ExplorationRow[], sort: SortState): ExplorationRow[] {
  if (!sort) return rows;
  const sorted = [...rows];
  sorted.sort((a, b) => {
    if (sort.columnId === "name") {
      const cmp = a.name.localeCompare(b.name, "pt-BR");
      return sort.direction === "asc" ? cmp : -cmp;
    }
    const av = explorationSortValue(sort.columnId, a);
    const bv = explorationSortValue(sort.columnId, b);
    return sort.direction === "asc" ? av - bv : bv - av;
  });
  return sorted;
}

function SortIcon({ active, direction }: { active: boolean; direction: "asc" | "desc" | null }) {
  if (!active || !direction) return <ChevronsUpDown className="h-3 w-3 text-overview-text-muted" aria-hidden="true" />;
  return direction === "asc" ? (
    <ChevronUp className="h-3 w-3 text-overview-text-primary" aria-hidden="true" />
  ) : (
    <ChevronDown className="h-3 w-3 text-overview-text-primary" aria-hidden="true" />
  );
}

/** Só aceita http(s) — o link vem da Meta ou da planilha do cliente, nunca
 * renderizar `javascript:` ou outro esquema. */
function safePermalink(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Pedido do usuário: Anúncios em lista "com link pra ver o anúncio no insta
 * mesmo". Mostra "Instagram" quando o link é de lá e "Facebook" no fallback
 * (anúncio sem post no Instagram). */
function AdPermalink({ url }: { url: string | null | undefined }) {
  const href = safePermalink(url);
  if (!href) return null;
  const isInstagram = /(^|\.)instagram\.com$/i.test(new URL(href).hostname);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      className="mitza-pressable inline-flex shrink-0 items-center gap-1 rounded-md border border-overview-border px-2 py-0.5 text-xs font-medium text-overview-text-secondary hover:bg-overview-surface-hover hover:text-overview-text-primary"
    >
      {isInstagram ? "Ver no Instagram" : "Ver no Facebook"}
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

function ExplorationTable({
  rows,
  columns,
  visibleColumnIds,
  sort,
  onSortChange,
  onRowClick,
  emptyMessage,
  showCampaignNames,
}: {
  rows: ExplorationRow[];
  columns: ReturnType<typeof buildExplorationColumns>;
  visibleColumnIds: ExplorationColumnId[];
  sort: SortState;
  onSortChange: (columnId: ExplorationColumnId) => void;
  onRowClick?: (row: ExplorationRow) => void;
  emptyMessage: string;
  /** KOFF Analytics — "entrar diretamente em qualquer nível": entrada
   * direta (sem campanha selecionada) mistura linhas de campanhas
   * diferentes — mostra a legenda `row.campaignNames` embaixo do nome pra
   * nunca deixar ambíguo de onde cada conjunto/anúncio vem. `false` no
   * modo escopado (já sabido pela campanha selecionada, repetir seria
   * ruído). */
  showCampaignNames: boolean;
}) {
  const columnsById = new Map(columns.map((col) => [col.id, col]));
  const visibleColumns = visibleColumnIds.map((id) => columnsById.get(id)).filter((col): col is NonNullable<typeof col> => col !== undefined);
  const sortedRows = sortRows(rows, sort);

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-overview-border px-4 py-6 text-center text-sm text-overview-text-secondary">
        {emptyMessage}
      </p>
    );
  }

  // Etapa "Linha resumo consolidada" (pedido explícito do usuário): totais
  // do MESMO conjunto exibido (já com busca/filtro aplicados por quem
  // chama — `rows` aqui já é `filteredRows`) — nunca uma segunda consulta,
  // reaproveita só os campos que as próprias linhas já carregam.
  const totals = buildExplorationTotals(rows, goalsFromColumns(columns));

  return (
    <div className="max-h-[520px] overflow-auto rounded-lg border border-overview-border">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-overview-surface-subtle">
          <tr>
            {visibleColumns.map((col) => (
              <th
                key={col.id}
                scope="col"
                className={`border-b border-overview-border px-3.5 py-2.5 text-xs font-bold uppercase tracking-wide text-overview-text-muted ${
                  col.align === "right" ? "text-right" : "text-left"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSortChange(col.id)}
                  className={`mitza-pressable inline-flex items-center gap-1 ${col.align === "right" ? "flex-row-reverse" : ""} hover:text-overview-text-primary`}
                >
                  {col.label}
                  <SortIcon active={sort?.columnId === col.id} direction={sort?.columnId === col.id ? sort.direction : null} />
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => (
            <tr
              key={row.id}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`border-b border-overview-border/60 last:border-0 ${onRowClick ? "mitza-pressable cursor-pointer hover:bg-overview-surface-hover" : ""}`}
            >
              {visibleColumns.map((col) => (
                <td
                  key={col.id}
                  className={`whitespace-nowrap px-3.5 py-2.5 tabular-nums text-overview-text-primary ${col.align === "right" ? "text-right" : "text-left font-medium"}`}
                >
                  {col.id === "name" && row.permalinkUrl !== undefined ? (
                    <span className="flex items-center gap-2">
                      <span>{formatExplorationCell(col.id, row)}</span>
                      <AdPermalink url={row.permalinkUrl} />
                    </span>
                  ) : (
                    formatExplorationCell(col.id, row)
                  )}
                  {col.id === "name" && showCampaignNames && row.campaignNames && row.campaignNames.length > 0 && (
                    <span className="mt-0.5 block truncate text-xs font-normal normal-case text-overview-text-muted">
                      {row.campaignNames.join(" · ")}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="sticky bottom-0 border-t-2 border-overview-border bg-overview-surface-subtle font-semibold">
            {visibleColumns.map((col) => (
              <td
                key={col.id}
                className={`whitespace-nowrap px-3.5 py-2.5 tabular-nums text-overview-text-primary ${col.align === "right" ? "text-right" : "text-left"}`}
              >
                {col.id === "name" ? "Total" : (totals.get(col.id) ?? "—")}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Etapa "Otimizacao mobile - Fase 2" (pedido explicito do usuario, achado
 * da auditoria da Fase 1): `ExplorationTable` forca rolagem horizontal em
 * qualquer celular (`min-w-[640px]`) mesmo mostrando so 2-3 colunas - aqui
 * embaixo de `lg:` essa mesma lista de linhas vira cards empilhados (MESMO
 * dado/ordenacao/colunas visiveis de sempre, nenhuma segunda logica) -
 * mesma linguagem visual que `AdCardGrid` ja usa pra Anuncios, reaproveitada
 * em vez de inventada. Sort por toque: mesmos pills de "Ordenar por" do
 * AdCardGrid, mas chamando o MESMO `onSortChange`/ciclo asc-desc-off da
 * tabela (nunca uma segunda regra de ordenacao).
 */
function ExplorationCardList({
  rows,
  columns,
  visibleColumnIds,
  sort,
  onSortChange,
  onRowClick,
  emptyMessage,
  showCampaignNames,
}: {
  rows: ExplorationRow[];
  columns: ReturnType<typeof buildExplorationColumns>;
  visibleColumnIds: ExplorationColumnId[];
  sort: SortState;
  onSortChange: (columnId: ExplorationColumnId) => void;
  onRowClick?: (row: ExplorationRow) => void;
  emptyMessage: string;
  showCampaignNames: boolean;
}) {
  const columnsById = new Map(columns.map((col) => [col.id, col]));
  const visibleColumns = visibleColumnIds.map((id) => columnsById.get(id)).filter((col): col is NonNullable<typeof col> => col !== undefined);
  const metricColumns = visibleColumns.filter((col) => col.id !== "name");
  const sortedRows = sortRows(rows, sort);

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-overview-border px-4 py-6 text-center text-sm text-overview-text-secondary">
        {emptyMessage}
      </p>
    );
  }

  // Etapa "Linha resumo consolidada": mesmo total de `ExplorationTable`
  // (desktop), só reapresentado como card — nunca um segundo cálculo.
  const totals = buildExplorationTotals(rows, goalsFromColumns(columns));

  return (
    <div>
      {metricColumns.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-overview-text-muted">Ordenar por</span>
          {metricColumns.map((col) => {
            const active = sort?.columnId === col.id;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => onSortChange(col.id)}
                className={`mitza-pressable rounded-full px-2.5 py-1 text-xs font-medium ${
                  active ? "bg-brand text-white" : "border border-overview-border text-overview-text-secondary hover:text-overview-text-primary"
                }`}
              >
                {col.label}
                {active && (sort.direction === "desc" ? " ↓" : " ↑")}
              </button>
            );
          })}
        </div>
      )}
      <div className={`flex flex-col gap-2 ${metricColumns.length > 0 ? "mt-3" : ""}`}>
        {metricColumns.length > 0 && (
          <div className="rounded-lg border border-overview-border bg-overview-surface-subtle p-3">
            <p className="text-sm font-semibold text-overview-text-primary">Total</p>
            <div className="mt-2 flex flex-col gap-1 border-t border-overview-border pt-2">
              {metricColumns.map((col) => (
                <div key={col.id} className="flex items-baseline justify-between gap-2">
                  <p className="text-[11px] font-medium text-overview-text-muted">{col.label}</p>
                  <p className="text-sm font-semibold tabular-nums text-overview-text-primary">{totals.get(col.id) ?? "—"}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        {sortedRows.map((row) => (
          <div
            key={row.id}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={`rounded-lg border border-overview-border bg-overview-surface p-3 ${onRowClick ? "mitza-pressable cursor-pointer hover:bg-overview-surface-hover" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-overview-text-primary">{row.name}</p>
              <AdPermalink url={row.permalinkUrl} />
            </div>
            {showCampaignNames && row.campaignNames && row.campaignNames.length > 0 && (
              <p className="truncate text-xs text-overview-text-muted">{row.campaignNames.join(" · ")}</p>
            )}
            {metricColumns.length > 0 && (
              <div className="mt-2 flex flex-col gap-1 border-t border-overview-border pt-2">
                {metricColumns.map((col) => (
                  <div key={col.id} className="flex items-baseline justify-between gap-2">
                    <p className="text-[11px] font-medium text-overview-text-muted">{col.label}</p>
                    <p className="text-sm font-semibold tabular-nums text-overview-text-primary">{formatExplorationCell(col.id, row)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ColumnPicker({
  columns,
  visibleColumnIds,
  onToggle,
}: {
  columns: ReturnType<typeof buildExplorationColumns>;
  visibleColumnIds: ExplorationColumnId[];
  onToggle: (id: ExplorationColumnId) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen((current) => !current)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className="mitza-pressable inline-flex h-9 items-center gap-1.5 rounded-lg border border-overview-border bg-overview-surface px-2.5 text-xs font-medium text-overview-text-secondary hover:bg-overview-surface-hover hover:text-overview-text-primary"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        Colunas
      </button>

      {isOpen && (
        <div
          id={panelId}
          className="absolute right-0 z-20 mt-2 w-56 max-w-[85vw] rounded-lg border border-overview-border bg-overview-surface p-3 shadow-[var(--shadow-float)]"
        >
          <ul className="flex flex-col gap-0.5">
            {columns.map((col) => (
              <li key={col.id}>
                <label className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm text-overview-text-primary hover:bg-overview-surface-hover">
                  <input
                    type="checkbox"
                    checked={visibleColumnIds.includes(col.id)}
                    disabled={col.id === "name"}
                    onChange={() => onToggle(col.id)}
                    className="h-4 w-4 rounded border-overview-border text-brand focus:ring-brand disabled:opacity-50"
                  />
                  {col.label}
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SearchInput({ value, mode, onValueChange, onModeChange }: { value: string; mode: NameFilterMode; onValueChange: (v: string) => void; onModeChange: (m: NameFilterMode) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Modo da busca"
        value={mode}
        onChange={(event) => onModeChange(event.target.value as NameFilterMode)}
        className="min-h-9 shrink-0 rounded-lg border border-overview-border bg-overview-surface px-2 text-xs text-overview-text-primary"
      >
        <option value="contains">contém</option>
        <option value="not_contains">não contém</option>
      </select>
      <input
        type="text"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder="Buscar por nome"
        aria-label="Buscar por nome"
        className="min-h-9 min-w-[140px] flex-1 basis-full rounded-lg border border-overview-border bg-overview-surface px-2.5 text-xs text-overview-text-primary placeholder:text-overview-text-muted sm:w-56 sm:basis-auto sm:flex-none"
      />
    </div>
  );
}

export function CockpitAdExplorationSection({
  clientId,
  campaigns,
  adSetDailyRows,
  creativeDailyRows,
  /** KOFF Analytics — "Adaptar o sistema": Campanhas e Anúncios viraram
   * páginas próprias (menu lateral) em vez de abas de uma mesma seção —
   * cada página abre direto na aba certa, sem o usuário precisar trocar
   * manualmente ao entrar. `"campaigns"` preserva o comportamento de
   * sempre do Cockpit (única tela que ainda embute as 3 abas juntas). */
  initialLevel = "campaigns",
  /** "Persistência das colunas da tabela de exploração" (pedido explícito
   * do usuário) — seleção salva no banco (`clients.exploration_columns_*`),
   * compartilhada entre todos os usuários e replicada automaticamente pro
   * link público do cliente (`/r/[token]`), já que ambas as telas consomem
   * a mesma pipeline de dados. Substitui o antigo `localStorage` (por
   * dispositivo, nunca compartilhado). */
  storedColumnsByLevel,
  /** Etapa "CTR como meta de Seguidores" (pedido explícito do usuário) —
   * objetivo principal resolvido do cliente (`performanceReportData.
   * performanceGoal`, mesma fonte dos cards de métrica). Nunca aparece
   * sozinho via `row.resultType` (abaixo) quando o objetivo é "followers"
   * — a Graph API nunca atribui "ganhou um seguidor" a uma campanha
   * específica, então nenhuma linha jamais tem esse `resultType`. Sem
   * este prop, a coluna "CTR do link" (que substitui o par Resultado/
   * Custo sempre vazio desse objetivo) nunca apareceria no seletor. */
  primaryGoal,
  /** Cliente com agendamentos na Meta — libera as colunas "Agendamentos" e
   * "Custo por agendamento". Ausente = deduzido das linhas. */
  showSchedules,
}: {
  clientId: string;
  campaigns: ExplorationRow[];
  adSetDailyRows: AdSetDailyMetricRow[];
  creativeDailyRows: AdCreativeDailyMetricRow[];
  initialLevel?: ExplorationLevel;
  storedColumnsByLevel: StoredExplorationColumnsByLevel;
  primaryGoal: PerformanceGoal | null;
  showSchedules?: boolean;
}) {
  const [selectedCampaign, setSelectedCampaign] = useState<{ id: string; name: string } | null>(null);
  const [level, setLevel] = useState<ExplorationLevel>(initialLevel);
  const [searchText, setSearchText] = useState("");
  const [searchMode, setSearchMode] = useState<NameFilterMode>("contains");
  const [sort, setSort] = useState<SortState>(null);

  // Pedido explícito do usuário: colunas de Resultado/Custo específicas por
  // objetivo (Leads/CPL, Vendas/CPA, Conversas/Custo por conversa...), nunca
  // uma coluna genérica que muda de sentido conforme o objetivo principal.
  // `goalsPresent` é calculado da UNIÃO dos 3 níveis (nunca só do nível
  // ativo) — as colunas oferecidas no seletor ficam estáveis ao trocar de
  // aba Campanhas/Conjuntos/Anúncios, em vez de aparecer/sumir sozinhas.
  const goalsPresent = useMemo(() => {
    const goals = new Set<PerformanceGoal>();
    for (const row of campaigns) if (row.resultType) goals.add(row.resultType);
    for (const row of adSetDailyRows) if (row.resultType) goals.add(row.resultType);
    for (const row of creativeDailyRows) if (row.resultType) goals.add(row.resultType);
    // "followers" nunca chega aqui via `resultType` (comentário no prop
    // `primaryGoal` acima) — sem isto, o cliente com esse objetivo nunca
    // veria a coluna CTR do link.
    if (primaryGoal) goals.add(primaryGoal);
    return Array.from(goals);
  }, [campaigns, adSetDailyRows, creativeDailyRows, primaryGoal]);

  // O Cockpit informa (`showSchedules`); as páginas dedicadas de Campanhas/
  // Anúncios deduzem das próprias linhas.
  const hasSchedules = useMemo(
    () =>
      showSchedules ??
      (campaigns.some((row) => (row.schedules ?? 0) > 0) ||
        adSetDailyRows.some((row) => (row.schedules ?? 0) > 0) ||
        creativeDailyRows.some((row) => (row.schedules ?? 0) > 0)),
    [showSchedules, campaigns, adSetDailyRows, creativeDailyRows],
  );
  const columns = useMemo(() => buildExplorationColumns(goalsPresent, hasSchedules), [goalsPresent, hasSchedules]);
  const defaultColumnIds = useMemo(() => columns.filter((col) => col.defaultVisible).map((col) => col.id), [columns]);

  // Estado local por nível (um valor por aba, igual ao antigo `localStorage`
  // por `level`), re-sincronizado com o banco sempre que o CLIENTE muda
  // (troca pelo seletor, sem necessariamente remontar este componente) —
  // re-sincronizar só quando `clientId` muda (nunca por `level`) é o que
  // deixa um toggle feito nesta sessão sobreviver a trocar de aba e voltar,
  // sem esperar a revalidação do servidor. Ajuste de estado DURANTE o
  // render (padrão oficial do React pra "resetar estado quando uma prop
  // muda", nunca dentro de um `useEffect` — evitaria um render extra em
  // cascata) em vez de `useEffect`.
  const [columnsState, setColumnsState] = useState<{
    clientId: string;
    columnsByLevel: Record<ExplorationLevel, ExplorationColumnId[] | null>;
  }>(() => ({ clientId, columnsByLevel: resolveColumnsByLevel(storedColumnsByLevel, columns) }));

  if (columnsState.clientId !== clientId) {
    setColumnsState({ clientId, columnsByLevel: resolveColumnsByLevel(storedColumnsByLevel, columns) });
  }

  const columnsByLevel = columnsState.columnsByLevel;
  const visibleColumnIds = columnsByLevel[level] ?? defaultColumnIds;

  function toggleColumn(id: ExplorationColumnId) {
    if (id === "name") return;
    const current = columnsByLevel[level] ?? defaultColumnIds;
    const next = current.includes(id) ? current.filter((existing) => existing !== id) : [...current, id];
    setColumnsState((prev) => ({ ...prev, columnsByLevel: { ...prev.columnsByLevel, [level]: next } }));
    void updateExplorationColumnsAction(clientId, level, next);
  }

  function handleSortChange(columnId: ExplorationColumnId) {
    setSort((current) => {
      if (current?.columnId !== columnId) return { columnId, direction: "desc" };
      if (current.direction === "desc") return { columnId, direction: "asc" };
      return null;
    });
  }

  function handleSelectCampaign(row: ExplorationRow) {
    setSelectedCampaign({ id: row.id, name: row.name });
    setLevel("adsets");
    setSearchText("");
    setSort(null);
  }

  function handleClearScope() {
    setSelectedCampaign(null);
    setSearchText("");
    setSort(null);
  }

  function handleChangeLevel(next: ExplorationLevel) {
    setLevel(next);
    setSearchText("");
    setSort(null);
  }

  const normalizedSearch = searchText.trim().toLowerCase();

  const adSetRows: ExplorationRow[] = useMemo(() => {
    const scoped = selectedCampaign
      ? adSetDailyRows.filter((row) => (row.campaignId && row.campaignId === selectedCampaign.id) || row.campaignName === selectedCampaign.name)
      : adSetDailyRows;
    return buildAdSetSummaries(scoped).map(adSetSummaryToRow);
  }, [adSetDailyRows, selectedCampaign]);

  const adRows: ExplorationRow[] = useMemo(() => {
    const scoped = selectedCampaign
      ? creativeDailyRows.filter((row) => (row.campaignId && row.campaignId === selectedCampaign.id) || row.campaignName === selectedCampaign.name)
      : creativeDailyRows;
    return buildCreativeSummaries(scoped).map(creativeSummaryToRow);
  }, [creativeDailyRows, selectedCampaign]);

  const activeRows = level === "campaigns" ? campaigns : level === "adsets" ? adSetRows : adRows;
  const filteredRows = activeRows.filter((row) => matchesNameFilter(row.name, searchMode, normalizedSearch));
  const isScopedByCampaign = selectedCampaign !== null && level !== "campaigns";
  const emptyMessage =
    normalizedSearch !== ""
      ? "Nenhum resultado para esse filtro."
      : level === "campaigns"
        ? "Nenhuma campanha com investimento neste período."
        : level === "adsets"
          ? isScopedByCampaign
            ? "Nenhum conjunto de anúncios encontrado para esta campanha no período."
            : "Nenhum conjunto de anúncios encontrado no período."
          : isScopedByCampaign
            ? "Nenhum anúncio encontrado para esta campanha no período."
            : "Nenhum anúncio encontrado no período.";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Navegação de exploração" className="inline-flex w-fit items-center gap-1 rounded-full border border-overview-border bg-overview-surface p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => handleChangeLevel("campaigns")}
            className={`rounded-full px-3 py-1.5 ${level === "campaigns" ? "bg-brand text-white" : "text-overview-text-secondary hover:text-overview-text-primary"}`}
          >
            Campanhas
          </button>
          <button
            type="button"
            onClick={() => handleChangeLevel("adsets")}
            className={`rounded-full px-3 py-1.5 ${level === "adsets" ? "bg-brand text-white" : "text-overview-text-secondary hover:text-overview-text-primary"}`}
          >
            Conjuntos
          </button>
          <button
            type="button"
            onClick={() => handleChangeLevel("ads")}
            className={`rounded-full px-3 py-1.5 ${level === "ads" ? "bg-brand text-white" : "text-overview-text-secondary hover:text-overview-text-primary"}`}
          >
            Anúncios
          </button>
        </nav>

        {isScopedByCampaign && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-overview-border bg-overview-surface-subtle px-2.5 py-1 text-xs text-overview-text-secondary">
            <span>
              Campanha: <span className="font-medium text-overview-text-primary">{selectedCampaign?.name}</span>
            </span>
            <button
              type="button"
              onClick={handleClearScope}
              aria-label="Limpar campanha selecionada"
              className="mitza-pressable rounded-full px-1 text-overview-text-muted hover:text-overview-text-primary"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {level === "ads" && isScopedByCampaign && (
        <p className="mt-2 text-xs text-overview-text-muted">
          Anúncios desta campanha — a ligação direta com um Conjunto específico não está disponível nos dados atuais (limitação conhecida,
          documentada).
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <SearchInput value={searchText} mode={searchMode} onValueChange={setSearchText} onModeChange={setSearchMode} />
        {/* Pedido do usuário: Anúncios voltou a ser lista (mesma tabela de
            Campanhas/Conjuntos, com seletor de colunas), com link pro post
            do anúncio no Instagram ao lado do nome — sem grade de cards. */}
        <div className="relative ml-auto">
          <ColumnPicker columns={columns} visibleColumnIds={visibleColumnIds} onToggle={toggleColumn} />
        </div>
      </div>

      <div className="mt-3">
        <>
            <div className="hidden lg:block">
              <ExplorationTable
                rows={filteredRows}
                columns={columns}
                visibleColumnIds={visibleColumnIds}
                sort={sort}
                onSortChange={handleSortChange}
                onRowClick={level === "campaigns" ? handleSelectCampaign : undefined}
                showCampaignNames={level !== "campaigns" && !isScopedByCampaign}
                emptyMessage={emptyMessage}
              />
            </div>
            <div className="lg:hidden">
              <ExplorationCardList
                rows={filteredRows}
                columns={columns}
                visibleColumnIds={visibleColumnIds}
                sort={sort}
                onSortChange={handleSortChange}
                onRowClick={level === "campaigns" ? handleSelectCampaign : undefined}
                showCampaignNames={level !== "campaigns" && !isScopedByCampaign}
                emptyMessage={emptyMessage}
              />
            </div>
        </>
      </div>

      {level === "campaigns" && campaigns.length > 0 && (
        <p className="mt-2 text-xs text-overview-text-muted">Clique numa campanha para ver seus conjuntos e anúncios.</p>
      )}
    </div>
  );
}
