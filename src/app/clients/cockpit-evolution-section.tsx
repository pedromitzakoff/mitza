"use client";

import { useEffect, useRef, useState } from "react";
import { useCockpitDayTransition } from "./cockpit-day-transition";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCurrency, formatCount, formatPercent, formatShortDate } from "@/lib/format";
import type { ChartMetricUnit } from "@/lib/meta-ads-dashboard/evolution-data";
import type { EvolutionSeriesOption } from "@/lib/cockpit-evolution-merge";

/**
 * Layout do protótipo KOFF (pedido do usuário, 08/12/2026: "1 grande
 * grafico só mais completo"): os dois gráficos lado a lado viraram UM
 * gráfico combinado — a métrica do antigo lado esquerdo (padrão:
 * resultados) é a LINHA, a do antigo lado direito (padrão: investimento)
 * são as BARRAS, cada uma no seu eixo. As chaves "left"/"right" do
 * `localStorage` continuam as mesmas, então a escolha salva de cada
 * cliente vira linha/barras sem perder nada. O histórico abaixo descreve
 * as etapas anteriores.
 *
 * KOFF Analytics — "Refinamento de UX e filtros globais do Cockpit" (pedido
 * explícito do usuário): "Evolução da performance" passa a ser SEMPRE
 * exatamente DOIS gráficos visíveis, lado a lado no desktop, cada um com
 * seu PRÓPRIO seletor de métrica — nunca mais o modo "Outra métrica" (que
 * fazia um dos dois gráficos depender da escolha do outro). Seleção de cada
 * lado é independente e persistida por cliente (`localStorage`, mesmo
 * padrão de `cockpit-ad-metric-cards.tsx`/`cockpit-ad-exploration-section.tsx`
 * — nunca uma tabela nova). Defaults (resolvidos por quem monta a página,
 * com o contexto completo de quais séries existem): esquerda = resultados,
 * direita = investimento.
 *
 * Etapa "Gráficos de Evolução, refinamento visual" (pedido explícito do
 * usuário: "ferramentas de análise visual claras, elegantes e interativas"):
 * cabeçalho com valor agregado do período + variação % (nunca calculado por
 * média simples de pontos diários — `total`/`previousTotal` já vêm prontos
 * de `evolution-data.ts`/`cockpit-evolution-merge.ts`), tooltip com
 * comparação ao período anterior por posição, eixo X cortado no último dia
 * com dado real (nunca estendido até o fim do mês), e linha pontilhada
 * opcional do período anterior. Nenhum cálculo novo de agregação aqui —
 * este arquivo só formata/compõe o que os dois módulos de dados já
 * calculam.
 */

function formatMetricValue(unit: ChartMetricUnit, value: number): string {
  switch (unit) {
    case "currency":
      return formatCurrency(value);
    case "percent":
      return formatPercent(value * 100);
    case "ratio":
      return `${value.toFixed(2)}x`;
    case "count":
      return formatCount(value);
  }
}

/** Variação % entre dois valores — `null` sem base confiável pra comparar
 * (período anterior ausente, ou zero: "variação sobre zero" não é um
 * percentual, nunca `Infinity`/`NaN` exibido). Mesma convenção de
 * `safeDivide` (`lib/performance.ts`): denominador zero/ausente → `null`. */
export function computeVariationFraction(current: number | null, previous: number | null | undefined): number | null {
  if (current === null || previous === null || previous === undefined || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export function formatSignedPercent(fraction: number): string {
  const sign = fraction > 0 ? "+" : fraction < 0 ? "−" : "";
  return `${sign}${formatPercent(Math.abs(fraction) * 100)}`;
}

export type ChartRow = { date: string; value: number | null; previousValue?: number | null; barValue?: number | null; costValue?: number | null; extraValue?: number | null };

/** Monta as linhas do gráfico — período atual sempre; período anterior
 * (quando existe e o toggle está ligado) entra alinhado por ÍNDICE/posição,
 * nunca por data civil (datas diferentes entre os dois períodos, mesma
 * convenção já documentada em `evolution-data.ts`). */
export function buildRows(current: EvolutionSeriesOption["current"], previous: EvolutionSeriesOption["previous"] | undefined, showPrevious: boolean): ChartRow[] {
  return current.map((point, index) => ({
    date: point.date,
    value: point.value,
    previousValue: showPrevious && previous ? (previous[index]?.value ?? null) : undefined,
  }));
}

/** Corta a cauda de dias sem nenhum dado (fim do mês corrente ainda não
 * vivido, ou sincronização ainda não chegou) — pedido explícito do usuário:
 * "não estender a linha artificialmente até o fim do mês". Só a CAUDA:
 * um vão no MEIO da série (dia sem dado entre dois dias com dado) continua
 * intocado — isso é informação real (dia sem sincronizar), nunca escondida.
 * Série inteiramente vazia fica como está (nada pra cortar). */
export function trimTrailingEmptyRows(rows: ChartRow[]): ChartRow[] {
  let lastWithData = -1;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].value !== null) {
      lastWithData = i;
      break;
    }
  }
  if (lastWithData === -1) return rows;
  return rows.slice(0, lastWithData + 1);
}

const SELECT_CLASS = "min-h-9 w-full rounded-lg border border-overview-border bg-overview-surface px-2 text-xs text-overview-text-primary";
const STORAGE_KEY_PREFIX = "mitza:cockpit:evolution:";

/** "left" = linha principal, "right" = barras, "cost" = linha de custo,
 * "extra" = 3ª linha (custo por agendamento), só pra quem tem esse dado. */
type Side = "left" | "right" | "cost" | "extra";

function loadStoredMetricId(clientId: string, side: Side): string | null {
  try {
    return window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${side}:${clientId}`);
  } catch {
    return null;
  }
}

function saveStoredMetricId(clientId: string, side: Side, id: string) {
  try {
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${side}:${clientId}`, id);
  } catch {
    // Armazenamento indisponível — seleção não persiste entre sessões nesse caso, nunca quebra a tela.
  }
}

/** Acrescenta uma série extra (barras ou custo) às linhas, casando pela
 * data (todas vêm do mesmo período consultado). */
function attachSeriesValues(rows: ChartRow[], extra: EvolutionSeriesOption | undefined, key: "barValue" | "costValue" | "extraValue"): ChartRow[] {
  if (!extra) return rows;
  const byDate = new Map(extra.current.map((point) => [point.date, point.value]));
  return rows.map((row) => ({ ...row, [key]: byDate.get(row.date) ?? null }));
}

/** Mesmo corte de `trimTrailingEmptyRows`, considerando linha OU barra:
 * um dia só com investimento (sem resultado ainda) continua no gráfico. */
function trimTrailingEmptyCombinedRows(rows: ChartRow[]): ChartRow[] {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.value !== null || (row.barValue ?? null) !== null || (row.costValue ?? null) !== null || (row.extraValue ?? null) !== null) return rows.slice(0, i + 1);
  }
  return rows;
}

interface EvolutionTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: readonly { payload?: ChartRow }[];
  line: EvolutionSeriesOption;
  bar: EvolutionSeriesOption | undefined;
  cost: EvolutionSeriesOption | undefined;
  extra: EvolutionSeriesOption | undefined;
}

function EvolutionTooltip({ active, payload, label, line, bar, cost, extra }: EvolutionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const dayVariation = computeVariationFraction(row.value, row.previousValue);

  return (
    <div className="rounded-lg border border-overview-border bg-overview-surface px-3 py-2 text-xs text-overview-text-primary shadow-sm">
      <p className="font-medium">{typeof label === "string" ? formatShortDate(label) : label}</p>
      <p className="mt-1 flex items-center gap-1.5 tabular-nums">
        <span className="h-0.5 w-3 shrink-0 rounded bg-brand" aria-hidden="true" />
        {line.label}: {row.value !== null ? formatMetricValue(line.unit, row.value) : "—"}
      </p>
      {row.previousValue !== undefined && row.previousValue !== null && (
        <p className="mt-0.5 pl-[18px] text-overview-text-muted tabular-nums">
          Período anterior: {formatMetricValue(line.unit, row.previousValue)}
          {dayVariation !== null && <span> ({formatSignedPercent(dayVariation)})</span>}
        </p>
      )}
      {bar && (
        <p className="mt-1 flex items-center gap-1.5 tabular-nums">
          <span className="h-2.5 w-3 shrink-0 rounded-sm bg-brand/25" aria-hidden="true" />
          {bar.label}: {row.barValue !== undefined && row.barValue !== null ? formatMetricValue(bar.unit, row.barValue) : "—"}
        </p>
      )}
      {cost && (
        <p className="mt-1 flex items-center gap-1.5 tabular-nums">
          <span className="h-0.5 w-3 shrink-0 rounded bg-foreground" aria-hidden="true" />
          {cost.label}: {row.costValue !== undefined && row.costValue !== null ? formatMetricValue(cost.unit, row.costValue) : "—"}
        </p>
      )}
      {extra && (
        <p className="mt-1 flex items-center gap-1.5 tabular-nums">
          <span className="h-0.5 w-3 shrink-0 rounded bg-overview-warning" aria-hidden="true" />
          {extra.label}: {row.extraValue !== undefined && row.extraValue !== null ? formatMetricValue(extra.unit, row.extraValue) : "—"}
        </p>
      )}
    </div>
  );
}

const SWATCH_CLASS = {
  line: "h-0.5 w-3.5 shrink-0 rounded bg-brand",
  bar: "h-3 w-3.5 shrink-0 rounded-sm bg-brand/25",
  cost: "h-0.5 w-3.5 shrink-0 rounded bg-foreground",
  extra: "h-0.5 w-3.5 shrink-0 rounded bg-overview-warning",
} as const;

function MetricTotal({ metric, swatch }: { metric: EvolutionSeriesOption; swatch: keyof typeof SWATCH_CLASS }) {
  const variation = computeVariationFraction(metric.total, metric.previousTotal);
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-overview-text-secondary">
        <span className={SWATCH_CLASS[swatch]} aria-hidden="true" />
        <span className="truncate">{metric.label}</span>
      </p>
      <div className="mt-0.5 flex items-baseline gap-2">
        <p className="text-xl font-bold tracking-tight tabular-nums text-overview-text-primary">
          {metric.total !== null ? formatMetricValue(metric.unit, metric.total) : "—"}
        </p>
        {variation !== null && (
          <span className={`text-xs font-medium tabular-nums ${variation > 0 ? "text-emerald-600" : variation < 0 ? "text-red-600" : "text-overview-text-muted"}`}>
            {variation > 0 ? "▲" : variation < 0 ? "▼" : ""} {formatSignedPercent(variation)} vs. anterior
          </span>
        )}
      </div>
    </div>
  );
}

function CombinedEvolutionChart({
  line,
  bar,
  cost,
  extra,
  rows,
  focusDay,
  onSelectDay,
}: {
  line: EvolutionSeriesOption;
  bar: EvolutionSeriesOption | undefined;
  cost: EvolutionSeriesOption | undefined;
  extra: EvolutionSeriesOption | undefined;
  rows: ChartRow[];
  focusDay: string | null;
  onSelectDay: (date: string) => void;
}) {
  // Duas linhas de custo em reais dividem a MESMA escala (senão uma pareceria
  // maior que a outra sem ser); unidade diferente ganha eixo próprio.
  const extraAxisId = extra && cost && extra.unit === cost.unit ? "cost" : "extra";
  const hasPrevious = rows.some((r) => r.previousValue !== undefined);
  // Clique em QUALQUER ponto da coluna do dia (pedido do usuário, 11/12/2026:
  // "em qualquer lugar que esteja na linha vertical da data"). O dia sai da
  // POSIÇÃO do clique dentro da área do gráfico (grade), nunca do último
  // movimento do mouse: o Recharts atualiza o hover com atraso, e um clique
  // rápido num dia novo acabava usando o dia anterior (e desmarcava).
  const containerRef = useRef<HTMLDivElement>(null);

  function dayAtClientX(clientX: number): string | undefined {
    const grid = containerRef.current?.querySelector(".recharts-cartesian-grid");
    const rect = grid?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rows.length === 0) return undefined;
    const x = clientX - rect.left;
    if (x < 0 || x > rect.width) return undefined;
    // Com barras o eixo é em faixas (cada dia ocupa 1/n da largura); só com
    // linhas os dias ficam em pontos, do primeiro ao último canto.
    const index = bar
      ? Math.floor((x / rect.width) * rows.length)
      : Math.round((x / rect.width) * Math.max(rows.length - 1, 0));
    return rows[Math.min(Math.max(index, 0), rows.length - 1)]?.date;
  }

  return (
    <div
      ref={containerRef}
      className="h-72 w-full cursor-pointer lg:h-80 [&_*:focus]:outline-none [&_*:focus-visible]:outline-none"
      onClick={(event) => {
        const date = dayAtClientX(event.clientX);
        if (!date) return; // fora das colunas: o card do gráfico trata (volta ao período)
        event.stopPropagation();
        onSelectDay(date);
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={rows}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
        >
          <CartesianGrid stroke="var(--overview-border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(value: string) => formatShortDate(value)}
            tick={{ fontSize: 11, fill: "var(--overview-text-muted)" }}
            axisLine={{ stroke: "var(--overview-border)" }}
            tickLine={false}
            minTickGap={32}
          />
          <YAxis
            yAxisId="line"
            allowDecimals={line.unit !== "count"}
            tickFormatter={(value: number) => formatMetricValue(line.unit, value)}
            tick={{ fontSize: 11, fill: "var(--overview-text-muted)" }}
            axisLine={false}
            tickLine={false}
            width={72}
          />
          {bar && (
            <YAxis
              yAxisId="bar"
              orientation="right"
              allowDecimals={bar.unit !== "count"}
              tickFormatter={(value: number) => formatMetricValue(bar.unit, value)}
              tick={{ fontSize: 11, fill: "var(--overview-text-muted)" }}
              axisLine={false}
              tickLine={false}
              width={72}
            />
          )}
          {/* Custo tem eixo próprio e escondido: na mesma escala do
              investimento diário ele ficaria achatado no chão. O valor
              exato aparece no tooltip e no total acima. */}
          {cost && <YAxis yAxisId="cost" hide orientation="right" width={0} domain={[0, "auto"]} />}
          {extra && extraAxisId === "extra" && <YAxis yAxisId="extra" hide orientation="right" width={0} domain={[0, "auto"]} />}
          <Tooltip content={(props) => <EvolutionTooltip {...props} line={line} bar={bar} cost={cost} extra={extra} />} trigger="hover" cursor={{ fill: "var(--overview-border)", opacity: 0.35 }} />
          {focusDay && <ReferenceLine yAxisId="line" x={focusDay} stroke="var(--brand)" strokeDasharray="3 3" />}
          {bar && (
            <Bar yAxisId="bar" dataKey="barValue" fill="var(--brand)" fillOpacity={0.18} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false}>
              {rows.map((row) => (
                <Cell key={row.date} fillOpacity={focusDay === null ? 0.18 : row.date === focusDay ? 0.45 : 0.1} />
              ))}
            </Bar>
          )}
          {hasPrevious && (
            <Line
              yAxisId="line"
              type="monotone"
              dataKey="previousValue"
              stroke="var(--overview-text-muted)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
          {cost && (
            <Line
              yAxisId="cost"
              type="monotone"
              dataKey="costValue"
              stroke="var(--foreground)"
              strokeWidth={2}
              dot={{ r: 2, strokeWidth: 0, fill: "var(--foreground)" }}
              activeDot={{ r: 4 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
          {extra && (
            <Line
              yAxisId={extraAxisId}
              type="monotone"
              dataKey="extraValue"
              stroke="var(--overview-warning)"
              strokeWidth={2}
              dot={{ r: 2, strokeWidth: 0, fill: "var(--overview-warning)" }}
              activeDot={{ r: 4 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
          <Line
            yAxisId="line"
            type="monotone"
            dataKey="value"
            stroke="var(--brand)"
            strokeWidth={2.5}
            dot={{ r: 2.5, strokeWidth: 0, fill: "var(--brand)" }}
            activeDot={{ r: 5 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface CockpitEvolutionFreshnessView {
  /** "Dados até DD/MM" — `null` = frescor desconhecido (nenhuma fonte
   * habilitada tem `last_imported_date` ainda). */
  latestDataLabel: string | null;
  /** "há X" relativo — `null` = nenhuma fonte habilitada sincronizou com
   * sucesso ainda. */
  latestSyncLabel: string | null;
}

export function CockpitEvolutionSection({
  clientId,
  series,
  defaultLeftId,
  defaultRightId,
  defaultCostId,
  defaultExtraId = "",
  freshness,
  emptyMessage,
  focusDay = null,
}: {
  clientId: string;
  series: EvolutionSeriesOption[];
  /** Resolvidos por quem monta a página, com o contexto completo de quais
   * séries existem pra este cliente neste escopo: "left" = linha (padrão
   * resultados), "right" = barras (padrão investimento) — este componente
   * nunca decide sozinho qual id "parece" ser resultado/investimento. */
  defaultLeftId: string;
  defaultRightId: string;
  /** 3ª série — custo por resultado do objetivo ("" = nenhuma). */
  defaultCostId: string;
  /** 4ª série — custo por agendamento ("" = cliente sem agendamentos: nem o
   * seletor aparece). */
  defaultExtraId?: string;
  freshness?: CockpitEvolutionFreshnessView | null;
  /** Mostrado só quando `series` está vazia. */
  emptyMessage: string;
  /** Dia clicado (`?dia=`) — destacado no gráfico. */
  focusDay?: string | null;
}) {
  // Clique num dia (igual ao Looker Studio): o painel inteiro passa a
  // mostrar só aquele dia. Clicar de novo no mesmo dia volta ao período.
  // O estado é do painel todo (`CockpitDayTransitionProvider`), pra cards e
  // tabela reagirem no mesmo instante que o gráfico.
  const dayTransition = useCockpitDayTransition();
  const isPending = dayTransition?.isPending ?? false;
  const shownDay = dayTransition ? dayTransition.shownDay : focusDay;
  function handleSelectDay(date: string) {
    const next = shownDay === date ? null : date;
    dayTransition?.selectDay(next);
  }
  // Pedido do usuário (11/12/2026): com um dia selecionado, clicar em
  // qualquer lugar do card do gráfico FORA das colunas dos dias (eixos,
  // margens, título, totais) volta ao período inteiro, como no Looker
  // Studio. Seletores e botões continuam funcionando normalmente. Esc
  // também volta.
  function handleSectionClick(event: React.MouseEvent<HTMLElement>) {
    if (!shownDay || !dayTransition) return;
    if ((event.target as Element).closest("select, button, input, a, label, option")) return;
    dayTransition.selectDay(null);
  }
  useEffect(() => {
    if (!shownDay || !dayTransition) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dayTransition?.selectDay(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shownDay, dayTransition]);
  const [leftId, setLeftId] = useState(defaultLeftId);
  const [rightId, setRightId] = useState(defaultRightId);
  const [costId, setCostId] = useState(defaultCostId);
  const [extraId, setExtraId] = useState(defaultExtraId);
  const [showPrevious, setShowPrevious] = useState(false);

  // Mesmo cuidado de hidratação de sempre (CockpitAdMetricCards): a
  // primeira renderização usa sempre o default (idêntico servidor/cliente),
  // só troca pra preferência salva dentro de um useEffect.
  const availableIds = series.map((s) => s.id).join(",");
  useEffect(() => {
    function applyStoredSelection() {
      const storedLeft = loadStoredMetricId(clientId, "left");
      const storedRight = loadStoredMetricId(clientId, "right");
      setLeftId(storedLeft && series.some((s) => s.id === storedLeft) ? storedLeft : defaultLeftId);
      // "" = o usuário escolheu "Nenhuma" nas barras — respeitado.
      setRightId(storedRight === "" || (storedRight && series.some((s) => s.id === storedRight)) ? storedRight : defaultRightId);
      const storedCost = loadStoredMetricId(clientId, "cost");
      setCostId(storedCost === "" || (storedCost && series.some((s) => s.id === storedCost)) ? storedCost : defaultCostId);
      const storedExtra = loadStoredMetricId(clientId, "extra");
      setExtraId(storedExtra === "" || (storedExtra && series.some((s) => s.id === storedExtra)) ? storedExtra : defaultExtraId);
    }
    applyStoredSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, defaultLeftId, defaultRightId, defaultCostId, defaultExtraId, availableIds]);

  function handleSelect(side: Side, id: string) {
    if (side === "left") setLeftId(id);
    else if (side === "right") setRightId(id);
    else if (side === "cost") setCostId(id);
    else setExtraId(id);
    saveStoredMetricId(clientId, side, id);
  }

  const line = series.find((s) => s.id === leftId) ?? series[0];
  const barCandidate = series.find((s) => s.id === rightId);
  // Mesma métrica nos dois = só a linha (barras repetiriam o mesmo dado).
  const bar = barCandidate && barCandidate.id !== line?.id ? barCandidate : undefined;
  const costCandidate = series.find((s) => s.id === costId);
  const cost = costCandidate && costCandidate.id !== line?.id && costCandidate.id !== bar?.id ? costCandidate : undefined;
  const extraCandidate = defaultExtraId ? series.find((s) => s.id === extraId) : undefined;
  const extra = extraCandidate && ![line?.id, bar?.id, cost?.id].includes(extraCandidate.id) ? extraCandidate : undefined;
  const canComparePrevious = Boolean(line?.previous && line.previous.length > 0);
  const rows = line
    ? trimTrailingEmptyCombinedRows(
        attachSeriesValues(
          attachSeriesValues(attachSeriesValues(buildRows(line.current, line.previous, showPrevious && canComparePrevious), bar, "barValue"), cost, "costValue"),
          extra,
          "extraValue",
        ),
      )
    : [];

  return (
    <section className="rounded-lg border border-overview-border bg-overview-surface p-4" onClick={handleSectionClick}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-overview-text-primary">Evolução da performance</h2>
          <p className="mt-0.5 text-[11px] text-overview-text-muted">{isPending ? "Atualizando o painel…" : shownDay ? "Clique fora das colunas (ou no mesmo dia) para voltar ao período inteiro." : "Clique em um dia para ver o painel só daquele dia."}</p>
        </div>
        {freshness && (
          <p className="shrink-0 text-right text-[11px] text-overview-text-muted">
            {freshness.latestDataLabel ? `Dados até ${freshness.latestDataLabel}` : "Frescor dos dados: desconhecido"}
            {freshness.latestSyncLabel && <span className="block">Última sincronização: {freshness.latestSyncLabel}</span>}
          </p>
        )}
      </div>

      {series.length === 0 || !line ? (
        <p className="mt-3 text-sm text-overview-text-secondary">{emptyMessage}</p>
      ) : (
        <>
          <div className={`mt-3 grid grid-cols-1 gap-3 ${extra ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}`}>
            <MetricTotal metric={line} swatch="line" />
            {bar && <MetricTotal metric={bar} swatch="bar" />}
            {cost && <MetricTotal metric={cost} swatch="cost" />}
            {extra && <MetricTotal metric={extra} swatch="extra" />}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] font-medium text-overview-text-secondary sm:flex-none">
              Linha
              <select aria-label="Métrica da linha" value={line.id} onChange={(event) => handleSelect("left", event.target.value)} className={`${SELECT_CLASS} lg:w-48`}>
                {series.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] font-medium text-overview-text-secondary sm:flex-none">
              Barras
              <select aria-label="Métrica das barras" value={bar?.id ?? ""} onChange={(event) => handleSelect("right", event.target.value)} className={`${SELECT_CLASS} lg:w-48`}>
                <option value="">Nenhuma</option>
                {series
                  .filter((item) => item.id !== line.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] font-medium text-overview-text-secondary sm:flex-none">
              Linha 2
              <select aria-label="Métrica da segunda linha" value={cost?.id ?? ""} onChange={(event) => handleSelect("cost", event.target.value)} className={`${SELECT_CLASS} lg:w-48`}>
                <option value="">Nenhuma</option>
                {series
                  .filter((item) => item.id !== line.id && item.id !== bar?.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
              </select>
            </label>
            {defaultExtraId && (
              <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] font-medium text-overview-text-secondary sm:flex-none">
                Linha 3
                <select aria-label="Métrica da terceira linha" value={extra?.id ?? ""} onChange={(event) => handleSelect("extra", event.target.value)} className={`${SELECT_CLASS} lg:w-48`}>
                  <option value="">Nenhuma</option>
                  {series
                    .filter((item) => ![line.id, bar?.id, cost?.id].includes(item.id))
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {canComparePrevious && (
              <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-overview-text-secondary sm:ml-auto">
                <input type="checkbox" checked={showPrevious} onChange={(event) => setShowPrevious(event.target.checked)} className="h-3.5 w-3.5" />
                Comparar com período anterior
              </label>
            )}
          </div>

          <div className="mt-3">
            <CombinedEvolutionChart line={line} bar={bar} cost={cost} extra={extra} rows={rows} focusDay={shownDay} onSelectDay={handleSelectDay} />
          </div>
        </>
      )}
    </section>
  );
}
