"use client";

import { formatShortDate } from "@/lib/format";
import { useCockpitDayTransition } from "./cockpit-day-transition";

/** Mostra o dia clicado no gráfico (`?dia=`) e volta ao período inteiro. */
export function CockpitFocusDayChip() {
  const dayTransition = useCockpitDayTransition();
  const day = dayTransition?.shownDay ?? null;
  if (!day) return null;
  return (
    <button
      type="button"
      onClick={() => dayTransition?.selectDay(null)}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 py-1 text-xs font-medium text-white hover:opacity-90"
      title="Voltar ao período inteiro"
    >
      Só {formatShortDate(day)}
      <span aria-hidden="true">×</span>
    </button>
  );
}
