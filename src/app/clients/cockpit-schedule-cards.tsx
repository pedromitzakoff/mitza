import { COCKPIT_CARD_CLASSES } from "@/lib/cockpit-pace";
import type { ScheduleCardsView, ScheduleCardView } from "@/lib/meta-ads-dashboard/schedules";

/**
 * "Agendamentos" e "Custo por agendamento", logo depois do card de custo por
 * resultado e no mesmo desenho dele. Os valores chegam prontos de
 * `buildScheduleCards`.
 */
function ScheduleCard({ card }: { card: ScheduleCardView }) {
  return (
    <div className={`rounded-lg border p-2.5 ${COCKPIT_CARD_CLASSES}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-overview-text-secondary">{card.label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-overview-text-primary tabular-nums">{card.value}</p>
      <p className="text-xs text-overview-text-secondary">{card.detail}</p>
      {card.comparison && (
        <p className={`mt-1 text-xs font-medium ${card.comparison.tone === "positive" ? "text-emerald-600" : "text-overview-text-secondary"}`}>
          {card.comparison.text}
        </p>
      )}
    </div>
  );
}

export function CockpitScheduleCards({ cards }: { cards: ScheduleCardsView }) {
  return (
    <>
      <ScheduleCard card={cards.schedules} />
      <ScheduleCard card={cards.costPerSchedule} />
    </>
  );
}
