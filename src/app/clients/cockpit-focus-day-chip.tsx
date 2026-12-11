"use client";

import { usePathname, useRouter } from "next/navigation";
import { formatShortDate } from "@/lib/format";

/** Mostra o dia clicado no gráfico (`?dia=`) e volta ao período inteiro. */
export function CockpitFocusDayChip({ focusDay }: { focusDay: string }) {
  const router = useRouter();
  const pathname = usePathname();
  function clear() {
    const params = new URLSearchParams(window.location.search);
    params.delete("dia");
    const qs = params.toString();
    router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  }
  return (
    <button
      type="button"
      onClick={clear}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 py-1 text-xs font-medium text-white hover:opacity-90"
      title="Voltar ao período inteiro"
    >
      Só {formatShortDate(focusDay)}
      <span aria-hidden="true">×</span>
    </button>
  );
}
