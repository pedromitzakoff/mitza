import { COCKPIT_CARD_CLASSES } from "@/lib/cockpit-pace";
import type { MetricCardViewModel } from "@/lib/meta-ads-dashboard/metric-cards";

/**
 * 4º cartão do topo do Cockpit pra clientes sem vendas (decisão do usuário,
 * 08/12/2026: "CTR do link"). Clientes de vendas usam o cartão de ROAS no
 * mesmo lugar. O valor já chega pronto de `buildMetricCardViewModels`
 * (id "linkCtr") — este componente só desenha no mesmo padrão dos outros
 * três cartões do topo.
 */
export function CockpitLinkCtrCard({ card }: { card: MetricCardViewModel | null }) {
  return (
    <div className={`rounded-lg border p-2.5 ${COCKPIT_CARD_CLASSES}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-overview-text-secondary">CTR do link</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-overview-text-primary tabular-nums">{card?.value ?? "—"}</p>
      <p className="text-xs text-overview-text-secondary">Cliques no link ÷ impressões</p>
      {card?.comparison && (
        <p className={`mt-1 text-xs font-medium ${card.comparison.tone === "positive" ? "text-emerald-600" : "text-overview-text-secondary"}`}>
          {card.comparison.text}
        </p>
      )}
    </div>
  );
}
