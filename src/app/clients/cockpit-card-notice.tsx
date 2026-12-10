import type { CockpitInsight } from "@/lib/cockpit-diagnostics";

const TONE_CLASS: Record<CockpitInsight["severity"], { dot: string; text: string }> = {
  critical: { dot: "bg-red-500", text: "text-red-700 dark:text-red-400" },
  warning: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" },
  info: { dot: "bg-overview-text-muted", text: "text-overview-text-muted" },
};

/**
 * Aviso discreto DENTRO do card a que ele se refere (pedido do usuário,
 * 10/12/2026: "essa faixa de aviso ta feia... tem que ser sutil no proprio
 * card de CPL ou no card que for dela... nao crie uma faixa a mais").
 * Substitui a faixa vermelha `CockpitDiagnosticsCard` no Cockpit.
 */
export function CockpitCardNotice({ notices }: { notices: CockpitInsight[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-0.5">
      {notices.map((notice) => {
        const tone = TONE_CLASS[notice.severity];
        return (
          <p key={notice.id} className={`flex items-start gap-1.5 text-[11px] ${tone.text}`}>
            <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} aria-hidden="true" />
            <span>{notice.message}</span>
          </p>
        );
      })}
    </div>
  );
}

/** Para qual card cada aviso vai. Avisos de planejamento ("meta de custo
 * não configurada", "planejamento não configurado") não entram: os próprios
 * cards já dizem isso. */
export function splitCockpitNotices(insights: CockpitInsight[]) {
  return {
    budget: insights.filter((i) => i.id === "investimento"),
    cost: insights.filter((i) => i.id === "cpa"),
    result: insights.filter((i) => i.id.startsWith("source-") || i.id.startsWith("goal-")),
  };
}
