import type { PerformanceGoal } from "./performance-goals";

/**
 * Por que a identidade do criativo é `creativeName`, e não um ID do Meta?
 *
 * Quem olhar isso vindo da API do Meta pode estranhar: por que não usar
 * `creative_id`/`ad_id`/`video_id`, que já existem e parecem mais
 * "corretos" como chave? A resposta é operacional, não técnica: na agência,
 * o MESMO conceito de criativo é reaproveitado sob o MESMO nome sempre que
 * ele volta a rodar — é essa disciplina de nomenclatura, mantida pelo time
 * de mídia no próprio Meta Ads, que garante consistência ao longo do tempo.
 *
 * Os identificadores do Meta, ao contrário, mudam a cada duplicação de
 * anúncio ou reupload de asset — nunca são estáveis o suficiente pra servir
 * de identidade de um criativo que "existe" por meses ou anos. `ad_name`
 * (nosso `creativeName`) é o único campo que a agência efetivamente controla
 * e mantém estável.
 *
 * Por isso `creativeName` é a identidade canônica do Creative Analytics —
 * nunca `ad_id`/`creative_id`/`video_id`/`image_hash`, nunca hash de
 * imagem/vídeo, nunca nenhuma lógica de match/fuzzy/IA pra "descobrir" que
 * dois anúncios são o mesmo criativo. Se um nome for digitado errado, a
 * correção acontece no Meta (nunca editada internamente pela MITZA) e o
 * próximo sync já traz o nome certo — a MITZA nunca renomeia nada por
 * conta própria.
 */

/**
 * Núcleo puro do Módulo de Criativos (Creative Analytics — arquitetura
 * aprovada pelo usuário). Nunca conhece Supabase — só recebe linhas já
 * lidas de `ad_creative_daily_metrics` e devolve agregados prontos pra UI.
 *
 * Três responsabilidades DELIBERADAMENTE separadas, nunca combinadas ou
 * substituídas uma pela outra:
 *
 *   Creative Identity   → creativeName (client_id + creative_name)
 *   Visual Representation → previewImageUrl (opcional, enriquecimento)
 *   External Reference  → permalinkUrl (opcional, ação secundária)
 *
 * Identidade do criativo é SEMPRE `creativeName` (= `ad_name` do Meta,
 * nunca `ad_id`/`creative_id`/`video_id`/`image_hash` — esses ids não são
 * estáveis entre edições/reuploads). Toda consolidação por criativo
 * (somando todas as campanhas/dias) acontece aqui, em tempo de consulta —
 * nunca pré-computada/armazenada. CPA/CPC/CTR/ROAS são sempre recalculados
 * a partir de TOTAIS (nunca média simples de valores diários).
 *
 * `previewImageUrl` e `permalinkUrl` NUNCA sobem de "enriquecimento
 * opcional" pra "requisito" — o módulo tem que funcionar exatamente igual
 * (só com placeholder no lugar da imagem) pra um criativo que nunca teve
 * nenhum dos dois preenchidos. Se algum dia alguém for tornar um dos dois
 * obrigatório ("já que quase todo criativo tem imagem, vamos exigir"),
 * isso quebra a garantia de degradação graciosa que é a base deste módulo
 * — não faça isso sem reabrir essa decisão com o time.
 *
 * Degradação graciosa: qualquer indicador cuja coluna de origem nunca foi
 * configurada chega aqui como `null` (nunca `0` fabricado) e continua
 * `null` na saída — a UI decide, olhando pra esse `null`, se mostra ou
 * omite aquele indicador. Nenhuma regra por cliente aqui.
 */
export interface AdCreativeDailyMetricRow {
  date: string;
  campaignName: string;
  /** ID estável da campanha — `null` quando a fonte não tem `campaign_id`
   * populado (todo Stract hoje). Com ele (pipeline n8n + API oficial), o
   * Relatório filtra Criativos por funil direto por ID, nunca por nome. */
  campaignId: string | null;
  creativeName: string;
  creativePermalinkUrl: string | null;
  /**
   * Representação visual (imagem de capa) do criativo — ENRIQUECIMENTO
   * OPCIONAL, nunca parte da identidade. Deliberadamente `string | null`,
   * e deve continuar assim pra sempre: o Módulo de Criativos precisa
   * funcionar igual (com placeholder) mesmo quando nenhum criativo do
   * cliente tiver preview. NUNCA torne este campo obrigatório — "quase
   * todo criativo tem imagem" não é motivo suficiente pra isso virar um
   * requisito, porque quebraria a garantia de degradação graciosa que
   * sustenta o módulo inteiro.
   *
   * Hoje sempre `null` — nenhum mecanismo de preenchimento existe ainda
   * (sem scraping, sem download, sem cache de mídia). Nome deliberadamente
   * desacoplado de origem (nunca "thumbnailUrl"/"instagramImageUrl"):
   * amanhã pode vir do Instagram, da CDN do Meta, de upload manual, de
   * cache próprio (R2/S3/Supabase Storage) ou até ser gerada internamente
   * — este campo só representa "a imagem de capa", nunca de onde ela veio.
   * A UI já trata os dois estados; popular este campo no futuro não exige
   * nenhuma mudança estrutural aqui nem na UI.
   */
  previewImageUrl: string | null;
  spend: number;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
  /** Cliques no link/CTA de destino — DISTINTO de `clicks`. KOFF Analytics
   * Fase 2, Etapa 2.4. `null` em linhas antigas ou fontes sem esse campo. */
  linkClicks: number | null;
  /** Agendamentos (reuniões marcadas). `null`/ausente = dia sincronizado
   * antes de o campo existir, ou fonte sem ele — nunca `0` fabricado. */
  schedules?: number | null;
  resultType: PerformanceGoal | null;
  resultCount: number | null;
  revenue: number | null;
}

/** Soma dois valores nullable — `null` só quando os DOIS forem `null`
 * (indicador nunca configurado em nenhuma das linhas somadas); qualquer
 * outra combinação vira soma real, nunca fabricando um `0` pra um lado que
 * de fato tinha valor. */
function sumNullable(a: number | null, b: number | null): number | null {
  if (a === null && b === null) return null;
  return (a ?? 0) + (b ?? 0);
}

/** Normalização MÍNIMA do nome — só remove espaços acidentais no início/fim
 * (nunca fuzzy match, nunca mudança de caixa): "VIDEO - LAST TICKETS" e
 * " VIDEO - LAST TICKETS " são o MESMO criativo (espaçamento acidental na
 * origem), mas "VIDEO - LAST TICKETS" e "VIDEO - LAST TICKETS 2" continuam
 * sendo criativos diferentes. O nome normalizado também é o nome exibido —
 * determinístico por construção, nunca depende de qual linha chegou
 * primeiro (todo registro do mesmo grupo, por definição, produz o mesmo
 * nome normalizado). */
function normalizeCreativeName(creativeName: string): string {
  return creativeName.trim();
}

export interface CreativeSummary {
  /** Creative Identity — client_id (implícito no escopo da consulta) +
   * creative_name. A ÚNICA responsabilidade que nunca pode ficar `null`
   * nem opcional; `permalinkUrl`/`previewImageUrl` abaixo são só
   * enriquecimento em cima dela, nunca o contrário. */
  creativeName: string;
  /** External Reference — permalink da linha de DATA MAIS ANTIGA que tiver
   * um link registrado, fixado na "primeira aparição" do criativo, nunca
   * trocado por um link mais recente. Ação SECUNDÁRIA na UI (nunca a
   * representação visual do criativo — essa é sempre
   * `previewImageUrl`/placeholder). */
  permalinkUrl: string | null;
  /** Visual Representation — mesma regra de "primeira aparição" do
   * permalink (ver `AdCreativeDailyMetricRow.previewImageUrl`), pelo mesmo
   * motivo: um criativo que rodou por 2 anos sob o mesmo `creative_name`
   * sempre mostra a MESMA imagem, nunca a mais recente — isso cria memória
   * visual pro gestor reconhecer o card de relance. É este campo, não o
   * permalink, que decide o que a UI mostra como imagem do card. */
  previewImageUrl: string | null;
  campaignNames: string[];
  totalSpend: number;
  totalImpressions: number | null;
  totalReach: number | null;
  totalClicks: number | null;
  totalLinkClicks: number | null;
  totalSchedules?: number | null;
  resultType: PerformanceGoal | null;
  totalResultCount: number | null;
  totalRevenue: number | null;
  /** Custo por resultado — `null` sem `totalResultCount` (> 0). */
  cpa: number | null;
  /** Custo por clique — `null` sem `totalClicks` (> 0). */
  cpc: number | null;
  /** Taxa de clique — `null` sem `totalClicks`/`totalImpressions` (> 0). */
  ctr: number | null;
  /** Custo por mil impressões — `null` sem `totalImpressions` (> 0). */
  cpm: number | null;
  /** Taxa de clique NO LINK — `null` sem `totalLinkClicks`/`totalImpressions`. */
  linkCtr: number | null;
  /** Custo por clique NO LINK — `null` sem `totalLinkClicks` (> 0). */
  linkCpc: number | null;
  /** Investimento ÷ agendamentos — `null` sem agendamento no período. */
  costPerSchedule?: number | null;
  /** Retorno sobre investimento — `null` sem `totalRevenue`. */
  roas: number | null;
}

interface CreativeAccumulator {
  creativeName: string;
  permalinkUrl: string | null;
  permalinkDate: string | null;
  previewImageUrl: string | null;
  previewImageDate: string | null;
  campaignNames: Set<string>;
  totalSpend: number;
  totalImpressions: number | null;
  totalReach: number | null;
  totalClicks: number | null;
  totalLinkClicks: number | null;
  totalSchedules: number | null;
  resultType: PerformanceGoal | null;
  totalResultCount: number | null;
  totalRevenue: number | null;
}

function newAccumulator(creativeName: string): CreativeAccumulator {
  return {
    creativeName,
    permalinkUrl: null,
    permalinkDate: null,
    previewImageUrl: null,
    previewImageDate: null,
    campaignNames: new Set(),
    totalSpend: 0,
    totalImpressions: null,
    totalReach: null,
    totalClicks: null,
    totalLinkClicks: null,
    totalSchedules: null,
    resultType: null,
    totalResultCount: null,
    totalRevenue: null,
  };
}

function accumulateRow(acc: CreativeAccumulator, row: AdCreativeDailyMetricRow): void {
  acc.campaignNames.add(row.campaignName);
  acc.totalSpend += row.spend;
  acc.totalImpressions = sumNullable(acc.totalImpressions, row.impressions);
  acc.totalReach = sumNullable(acc.totalReach, row.reach);
  acc.totalClicks = sumNullable(acc.totalClicks, row.clicks);
  acc.totalLinkClicks = sumNullable(acc.totalLinkClicks, row.linkClicks);
  acc.totalSchedules = sumNullable(acc.totalSchedules, row.schedules ?? null);
  acc.totalResultCount = sumNullable(acc.totalResultCount, row.resultCount);
  acc.totalRevenue = sumNullable(acc.totalRevenue, row.revenue);
  if (row.resultType) acc.resultType = row.resultType;

  if (row.creativePermalinkUrl && (acc.permalinkDate === null || row.date < acc.permalinkDate)) {
    acc.permalinkUrl = row.creativePermalinkUrl;
    acc.permalinkDate = row.date;
  }
  if (row.previewImageUrl && (acc.previewImageDate === null || row.date < acc.previewImageDate)) {
    acc.previewImageUrl = row.previewImageUrl;
    acc.previewImageDate = row.date;
  }
}

function finishSummary(acc: CreativeAccumulator): CreativeSummary {
  return {
    creativeName: acc.creativeName,
    permalinkUrl: acc.permalinkUrl,
    previewImageUrl: acc.previewImageUrl,
    campaignNames: Array.from(acc.campaignNames).sort(),
    totalSpend: acc.totalSpend,
    totalImpressions: acc.totalImpressions,
    totalReach: acc.totalReach,
    totalClicks: acc.totalClicks,
    totalLinkClicks: acc.totalLinkClicks,
    totalSchedules: acc.totalSchedules,
    resultType: acc.resultType,
    totalResultCount: acc.totalResultCount,
    totalRevenue: acc.totalRevenue,
    cpa: acc.totalResultCount && acc.totalResultCount > 0 ? acc.totalSpend / acc.totalResultCount : null,
    cpc: acc.totalClicks && acc.totalClicks > 0 ? acc.totalSpend / acc.totalClicks : null,
    ctr: acc.totalClicks !== null && acc.totalImpressions && acc.totalImpressions > 0 ? acc.totalClicks / acc.totalImpressions : null,
    cpm: acc.totalImpressions && acc.totalImpressions > 0 ? (acc.totalSpend * 1000) / acc.totalImpressions : null,
    linkCtr:
      acc.totalLinkClicks !== null && acc.totalImpressions && acc.totalImpressions > 0 ? acc.totalLinkClicks / acc.totalImpressions : null,
    linkCpc: acc.totalLinkClicks && acc.totalLinkClicks > 0 ? acc.totalSpend / acc.totalLinkClicks : null,
    costPerSchedule: acc.totalSchedules && acc.totalSchedules > 0 ? acc.totalSpend / acc.totalSchedules : null,
    roas: acc.totalRevenue !== null && acc.totalSpend > 0 ? acc.totalRevenue / acc.totalSpend : null,
  };
}

/** `GROUP BY client_id, TRIM(creative_name)` em tempo de consulta — as
 * linhas de entrada já vêm filtradas por cliente e período; aqui só agrupa
 * por criativo, somando totais. Ordenado por investimento decrescente
 * (mesmo critério de prioridade usado no resto da plataforma: quem consome
 * mais verba aparece primeiro). */
export function buildCreativeSummaries(rows: AdCreativeDailyMetricRow[]): CreativeSummary[] {
  const byCreative = new Map<string, CreativeAccumulator>();

  for (const row of rows) {
    const creativeName = normalizeCreativeName(row.creativeName);
    const acc = byCreative.get(creativeName) ?? newAccumulator(creativeName);
    accumulateRow(acc, row);
    byCreative.set(creativeName, acc);
  }

  return Array.from(byCreative.values())
    .map(finishSummary)
    .sort((a, b) => b.totalSpend - a.totalSpend);
}

export interface CreativeCampaignBreakdown {
  campaignName: string;
  spend: number;
  impressions: number | null;
  reach: number | null;
  clicks: number | null;
  resultType: PerformanceGoal | null;
  resultCount: number | null;
  revenue: number | null;
  cpa: number | null;
  cpc: number | null;
  ctr: number | null;
  roas: number | null;
}

export interface CreativeEvolutionPoint {
  date: string;
  spend: number;
  resultCount: number | null;
}

export interface CreativeDetail {
  summary: CreativeSummary;
  /** Uma linha por campanha que usou este criativo — mesmos totais/índices
   * do resumo, recortados por campanha. */
  campaigns: CreativeCampaignBreakdown[];
  /** Uma linha por dia (soma de todas as campanhas daquele dia) — alimenta
   * o gráfico de evolução da tela de detalhe. */
  evolution: CreativeEvolutionPoint[];
}

/** Tela de detalhe de UM criativo — resumo (mesmo formato de
 * `buildCreativeSummaries`, recortado só pra esse nome) + campanhas +
 * evolução diária. `null` quando o criativo não tiver nenhuma linha no
 * período (nunca uma tela vazia fabricada — quem chama decide o 404/estado
 * vazio). */
export function buildCreativeDetail(rows: AdCreativeDailyMetricRow[], creativeName: string): CreativeDetail | null {
  const creativeRows = rows.filter((row) => row.creativeName === creativeName);
  if (creativeRows.length === 0) return null;

  const [summary] = buildCreativeSummaries(creativeRows);

  const byCampaign = new Map<
    string,
    { spend: number; impressions: number | null; reach: number | null; clicks: number | null; resultType: PerformanceGoal | null; resultCount: number | null; revenue: number | null }
  >();
  for (const row of creativeRows) {
    const acc = byCampaign.get(row.campaignName) ?? {
      spend: 0,
      impressions: null,
      reach: null,
      clicks: null,
      resultType: null,
      resultCount: null,
      revenue: null,
    };
    acc.spend += row.spend;
    acc.impressions = sumNullable(acc.impressions, row.impressions);
    acc.reach = sumNullable(acc.reach, row.reach);
    acc.clicks = sumNullable(acc.clicks, row.clicks);
    acc.resultCount = sumNullable(acc.resultCount, row.resultCount);
    acc.revenue = sumNullable(acc.revenue, row.revenue);
    if (row.resultType) acc.resultType = row.resultType;
    byCampaign.set(row.campaignName, acc);
  }

  const campaigns: CreativeCampaignBreakdown[] = Array.from(byCampaign.entries())
    .map(([campaignName, acc]) => ({
      campaignName,
      spend: acc.spend,
      impressions: acc.impressions,
      reach: acc.reach,
      clicks: acc.clicks,
      resultType: acc.resultType,
      resultCount: acc.resultCount,
      revenue: acc.revenue,
      cpa: acc.resultCount && acc.resultCount > 0 ? acc.spend / acc.resultCount : null,
      cpc: acc.clicks && acc.clicks > 0 ? acc.spend / acc.clicks : null,
      ctr: acc.clicks !== null && acc.impressions && acc.impressions > 0 ? acc.clicks / acc.impressions : null,
      roas: acc.revenue !== null && acc.spend > 0 ? acc.revenue / acc.spend : null,
    }))
    .sort((a, b) => b.spend - a.spend);

  const byDate = new Map<string, { spend: number; resultCount: number | null }>();
  for (const row of creativeRows) {
    const acc = byDate.get(row.date) ?? { spend: 0, resultCount: null };
    acc.spend += row.spend;
    acc.resultCount = sumNullable(acc.resultCount, row.resultCount);
    byDate.set(row.date, acc);
  }
  const evolution: CreativeEvolutionPoint[] = Array.from(byDate.entries())
    .map(([date, acc]) => ({ date, spend: acc.spend, resultCount: acc.resultCount }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return { summary, campaigns, evolution };
}
