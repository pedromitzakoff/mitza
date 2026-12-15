/**
 * Agendamentos e custo por agendamento (Meta, `conversions` ->
 * `schedule_total`). Rodar: npx tsx scripts/test-koff-agendamentos.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mapMetaInsightsRowToIngestRow } from "../src/lib/meta-api-fetch";
import { flattenMetaApiRowsToRawSourceRows, META_API_COLUMNS, validateMetaApiIngestPayload } from "../src/lib/meta-api-ingest";
import { aggregateAdSetDailyRows, aggregateCampaignDailyRows, buildAdSetDailyMetricsUpsertRows, buildCampaignDailyMetricsUpsertRows } from "../src/lib/import-sources";
import { resolveSyncWindow, ATTRIBUTION_WINDOW_DAYS } from "../src/lib/meta-api-direct-sync";
import { buildCampaignSummaries, type CampaignDailyMetricRow } from "../src/lib/campaign-analytics";
import { buildScheduleCards, buildScheduleSeries, summarizeSchedules } from "../src/lib/meta-ads-dashboard/schedules";
import { buildExplorationColumns, buildExplorationTotals, campaignSummaryToRow, formatExplorationCell } from "../src/lib/meta-ads-dashboard/exploration-data";

let passed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  assert.deepStrictEqual(actual, expected, `FALHOU: ${name}`);
  passed++;
  console.log(`  ok — ${name}`);
}

const raw = (over: object) => ({ date_start: "2026-12-14", campaign_id: "1", campaign_name: "A", adset_id: "11", adset_name: "Conj", spend: "100", ...over });
const total = (value: string) => [
  { action_type: "schedule_website", value },
  { action_type: "schedule_total", value },
];

// Coleta
check("lê schedule_total, sem somar schedule_website", mapMetaInsightsRowToIngestRow(raw({ conversions: total("3") }))?.schedules, 3);
check("sem conversions = 0", mapMetaInsightsRowToIngestRow(raw({}))?.schedules, 0);
check("nunca lê de actions", mapMetaInsightsRowToIngestRow(raw({ actions: total("9") }))?.schedules, 0);
check("conversions é pedido à Meta", /INSIGHTS_FIELDS =\s*"[^"]*,conversions"/.test(readFileSync("src/lib/meta-api-fetch.ts", "utf8")), true);

// Gravação: soma posicionamentos do mesmo dia
const ingestRows = [raw({ conversions: total("3"), spend: "100" }), raw({ conversions: total("1"), spend: "60" }), raw({ spend: "40" })].map((r) => mapMetaInsightsRowToIngestRow(r)!);
const flat = flattenMetaApiRowsToRawSourceRows(ingestRows);
const base = { dateColumn: META_API_COLUMNS.date, campaignNameColumn: META_API_COLUMNS.campaignName, spendColumn: META_API_COLUMNS.spend, schedulesColumn: META_API_COLUMNS.schedules };
const [campaignUpsert] = buildCampaignDailyMetricsUpsertRows("c", "s", "meta", aggregateCampaignDailyRows(flat, base));
check("campanha soma as linhas do dia", [campaignUpsert.spend, campaignUpsert.agendamentos], [200, 4]);
const [adSetUpsert] = buildAdSetDailyMetricsUpsertRows("c", "s", "meta", aggregateAdSetDailyRows(flat, { ...base, adSetNameColumn: META_API_COLUMNS.adSetName }));
check("conjunto soma as linhas do dia", adSetUpsert.agendamentos, 4);
check("coluna gerada nunca é enviada no upsert", "custo_por_agendamento" in campaignUpsert, false);
const [noField] = buildCampaignDailyMetricsUpsertRows("c", "s", "meta", aggregateCampaignDailyRows(flat, { ...base, schedulesColumn: null }));
check("fonte sem o campo grava null, não zero", noField.agendamentos, null);
check("payload externo com valor negativo é recusado", validateMetaApiIngestPayload({ accountId: "act_1", rows: [{ date: "2026-12-14", campaignId: "1", campaignName: "A", spend: 1, schedules: -1 }] }).ok, false);

// Cálculo
const row = (date: string, spend: number, schedules: number | null, campaignName = "A"): CampaignDailyMetricRow => ({
  date, channel: "meta", campaignName, campaignId: null, spend, impressions: null, reach: null, clicks: null, linkClicks: null, schedules, resultType: "leads", resultCount: 1, revenue: null,
});
check("referência da conta: 41.044,36 / 283 = 145,03", summarizeSchedules([row("2026-12-14", 41044.36, 283)]).costPerSchedule?.toFixed(2), "145.03");
check("custo do período = total ÷ total, nunca média dos dias", summarizeSchedules([row("2026-12-13", 100, 1), row("2026-12-14", 300, 9)]).costPerSchedule, 40);
check("zero agendamento: contagem 0, custo null", summarizeSchedules([row("2026-12-14", 100, 0)]), { spend: 100, schedules: 0, missingDays: 0, costPerSchedule: null });
check("dia sem o dado: custo null e dia contado", summarizeSchedules([row("2026-12-13", 100, null), row("2026-12-14", 100, 2)]), { spend: 200, schedules: 2, missingDays: 1, costPerSchedule: null });
check("linha solta sem o campo num dia coberto não vira dia faltando", summarizeSchedules([row("2026-12-14", 100, null, "B"), row("2026-12-14", 100, 2)]).missingDays, 0);

// Cards
const zero = buildScheduleCards([row("2026-12-14", 100, 0)], []);
check("sem agendamento: 0, traço e aviso", [zero.schedules.value, zero.costPerSchedule.value, zero.costPerSchedule.detail, zero.costPerSchedule.comparison], ["0", "—", "Sem agendamento no período", null]);
const compared = buildScheduleCards([row("2026-12-14", 100, 2)], [row("2026-12-13", 100, 1)]);
check("mais agendamento e custo menor são positivos", [compared.schedules.comparison, compared.costPerSchedule.comparison], [
  { text: "↑100% vs período anterior", tone: "positive" },
  { text: "↓50% vs período anterior", tone: "positive" },
]);
check("período anterior incompleto: sem variação", buildScheduleCards([row("2026-12-14", 100, 2)], [row("2026-12-12", 100, null), row("2026-12-13", 100, 1)]).schedules.comparison, null);

// Gráfico
const [countSeries, costSeries] = buildScheduleSeries({ start: "2026-12-12", end: "2026-12-14" }, [row("2026-12-12", 100, null), row("2026-12-13", 100, 0), row("2026-12-14", 100, 2)]);
check("dia sem dado é vão; zero é zero", countSeries.current.map((p) => p.value), [null, 0, 2]);
check("custo de dia sem agendamento é vão", costSeries.current.map((p) => p.value), [null, null, 50]);

// Tabela
const tableRows = buildCampaignSummaries([row("2026-12-14", 300, 2), row("2026-12-14", 100, 0, "B")]).map(campaignSummaryToRow);
check("linha com agendamento", [formatExplorationCell("schedules", tableRows[0]), tableRows[0].costPerSchedule], ["2", 150]);
check("linha sem agendamento", [formatExplorationCell("schedules", tableRows[1]), formatExplorationCell("costPerSchedule", tableRows[1])], ["0", "—"]);
check("total = investimento total ÷ total", [buildExplorationTotals(tableRows).get("schedules"), buildExplorationTotals(tableRows).get("costPerSchedule")?.replace(/\s/g, " ")], ["2", "R$ 200,00"]);
check("colunas só pra quem tem agendamentos", [false, true].map((on) => buildExplorationColumns(["leads"], on).some((c) => c.id === "costPerSchedule")), [false, true]);

// Janela de atribuição
check("janela longa cobre 7 dias após o clique", resolveSyncWindow("2026-12-15", ATTRIBUTION_WINDOW_DAYS), { since: "2026-12-08", until: "2026-12-15" });

// Migração
const sql = readFileSync("supabase/agendamentos.sql", "utf8");
for (const table of ["campaign_daily_metrics", "ad_set_daily_metrics", "ad_creative_daily_metrics"]) {
  check(`migração cobre ${table}`, [sql.includes(`alter table ${table} add column if not exists agendamentos`), sql.includes(`alter table ${table} add column if not exists custo_por_agendamento`)], [true, true]);
}
console.log(`\n${passed} testes passaram.`);
