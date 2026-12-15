import { buildPercentChangeComparison, type AnalyticsKpiComparison } from "@/lib/analytics";
import { formatCount, formatCurrency } from "@/lib/format";
import { listDatesInclusive } from "@/lib/monthly-budget";
import { computeCostPerResult } from "@/lib/performance";
import type { CampaignDailyMetricRow } from "@/lib/campaign-analytics";
import type { EvolutionSeriesOption } from "@/lib/cockpit-evolution-merge";
import type { PeriodRange } from "@/lib/period-comparison";

/**
 * Agendamentos (reuniões marcadas) e custo por agendamento — núcleo puro dos
 * dois cards e das duas séries do gráfico. Fonte: `campaign_daily_metrics`,
 * as mesmas linhas já lidas pelo Cockpit.
 *
 * "Sem dado" nunca vira zero: um dia com investimento em que NENHUMA linha
 * tem o campo é um dia sincronizado antes de ele existir. Num dia coberto,
 * uma linha solta sem o campo conta como zero.
 */
export interface SchedulesSummary {
  spend: number;
  /** `null` = nenhum dia do período tem o dado. */
  schedules: number | null;
  /** Dias com investimento e sem o dado (falta sincronizar de novo). */
  missingDays: number;
  /** `null` sem agendamento, ou com dias faltando (dividir o investimento
   * inteiro por uma contagem parcial daria um custo errado). */
  costPerSchedule: number | null;
}

interface ScheduleDay {
  spend: number;
  schedules: number | null;
}

function groupByDay(rows: CampaignDailyMetricRow[]): Map<string, ScheduleDay> {
  const days = new Map<string, ScheduleDay>();
  for (const row of rows) {
    const day = days.get(row.date) ?? { spend: 0, schedules: null };
    day.spend += row.spend;
    const schedules = row.schedules ?? null;
    if (schedules !== null) day.schedules = (day.schedules ?? 0) + schedules;
    days.set(row.date, day);
  }
  return days;
}

export function summarizeSchedules(rows: CampaignDailyMetricRow[]): SchedulesSummary {
  let spend = 0;
  let schedules: number | null = null;
  let missingDays = 0;
  for (const day of groupByDay(rows).values()) {
    spend += day.spend;
    if (day.schedules !== null) schedules = (schedules ?? 0) + day.schedules;
    else if (day.spend > 0) missingDays += 1;
  }
  const costPerSchedule = schedules !== null && missingDays === 0 ? computeCostPerResult(spend, schedules, true) : null;
  return { spend, schedules, missingDays, costPerSchedule };
}

export interface ScheduleCardView {
  label: string;
  value: string;
  /** Linha de apoio: estado do dado quando há algo a explicar. */
  detail: string;
  comparison: AnalyticsKpiComparison | null;
}

export interface ScheduleCardsView {
  schedules: ScheduleCardView;
  costPerSchedule: ScheduleCardView;
}

const NO_SCHEDULE_LABEL = "Sem agendamento no período";

export function buildScheduleCards(currentRows: CampaignDailyMetricRow[], previousRows: CampaignDailyMetricRow[]): ScheduleCardsView {
  const current = summarizeSchedules(currentRows);
  const previous = summarizeSchedules(previousRows);
  // Só compara períodos com o dado completo dos dois lados.
  const isComparable = current.missingDays === 0 && previous.missingDays === 0;

  const stateDetail =
    current.schedules === null
      ? current.missingDays > 0
        ? "Período ainda não sincronizado com este dado"
        : "Sem dados no período"
      : current.missingDays > 0
        ? `Parcial: ${current.missingDays} ${current.missingDays === 1 ? "dia" : "dias"} sem este dado`
        : current.schedules === 0
          ? NO_SCHEDULE_LABEL
          : null;

  return {
    schedules: {
      label: "Agendamentos",
      value: current.schedules !== null ? formatCount(current.schedules) : "—",
      detail: stateDetail ?? "Reuniões agendadas",
      comparison:
        isComparable && current.schedules !== null
          ? buildPercentChangeComparison(current.schedules, previous.schedules, "higher_is_better")
          : null,
    },
    costPerSchedule: {
      label: "Custo por agendamento",
      value: current.costPerSchedule !== null ? formatCurrency(current.costPerSchedule) : "—",
      detail: stateDetail ?? "Investimento ÷ agendamentos",
      comparison:
        isComparable && current.costPerSchedule !== null
          ? buildPercentChangeComparison(current.costPerSchedule, previous.costPerSchedule, "lower_is_better")
          : null,
    },
  };
}

export const SCHEDULES_SERIES_ID = "schedules";
export const COST_PER_SCHEDULE_SERIES_ID = "costPerSchedule";

/** Séries diárias pro gráfico. Dia sem o dado, ou custo de um dia sem
 * agendamento, é um vão na linha (nunca zero). */
export function buildScheduleSeries(period: PeriodRange, rows: CampaignDailyMetricRow[]): EvolutionSeriesOption[] {
  const days = groupByDay(rows);
  const dates = listDatesInclusive(period.start, period.end);
  const summary = summarizeSchedules(rows);
  return [
    {
      id: SCHEDULES_SERIES_ID,
      label: "Agendamentos",
      unit: "count",
      current: dates.map((date) => ({ date, value: days.get(date)?.schedules ?? null })),
      total: summary.schedules,
    },
    {
      id: COST_PER_SCHEDULE_SERIES_ID,
      label: "Custo por agendamento",
      unit: "currency",
      current: dates.map((date) => {
        const day = days.get(date);
        return { date, value: day && day.schedules !== null ? computeCostPerResult(day.spend, day.schedules, true) : null };
      }),
      total: summary.costPerSchedule,
    },
  ];
}
