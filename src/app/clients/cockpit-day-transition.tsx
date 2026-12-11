"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Troca de dia do Cockpit (`?dia=`, clique no gráfico) compartilhada pelo
 * painel inteiro. Pedido do usuário (11/12/2026): "o grafico atualiza
 * visualmente antes da tabela" — o gráfico destacava o dia na hora e os
 * cards/tabela só mudavam quando o servidor respondia (~0,5 s). Agora o
 * mesmo estado "carregando" chega a cards e tabela no instante do clique.
 */
interface DayTransition {
  isPending: boolean;
  /** Dia a mostrar agora: o pedido em andamento ou o da URL. */
  shownDay: string | null;
  selectDay: (next: string | null) => void;
}

const DayTransitionContext = createContext<DayTransition | null>(null);

export function CockpitDayTransitionProvider({ focusDay, children }: { focusDay: string | null; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [pendingDay, setPendingDay] = useState<string | null | undefined>(undefined);
  const shownDay = isPending && pendingDay !== undefined ? pendingDay : focusDay;

  function selectDay(next: string | null) {
    const params = new URLSearchParams(window.location.search);
    if (next === null) params.delete("dia");
    else params.set("dia", next);
    const qs = params.toString();
    setPendingDay(next);
    startTransition(() => {
      router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    });
  }

  return <DayTransitionContext.Provider value={{ isPending, shownDay, selectDay }}>{children}</DayTransitionContext.Provider>;
}

export function useCockpitDayTransition(): DayTransition | null {
  return useContext(DayTransitionContext);
}

/** Cards e tabelas: esmaecem no instante do clique, até os números do dia chegarem. */
export function CockpitPendingArea({ children }: { children: ReactNode }) {
  const ctx = useContext(DayTransitionContext);
  const isPending = ctx?.isPending ?? false;
  return (
    <div aria-busy={isPending || undefined} className={`transition-opacity duration-150 ${isPending ? "opacity-40" : "opacity-100"}`}>
      {children}
    </div>
  );
}
