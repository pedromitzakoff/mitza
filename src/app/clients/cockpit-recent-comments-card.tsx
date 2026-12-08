import { ExternalLink } from "lucide-react";
import { COCKPIT_CARD_CLASSES } from "@/lib/cockpit-pace";
import type { ClickUpRecentCommentsResult } from "@/lib/clickup-recent-comments";

/**
 * "Últimos comentários" (pedido do usuário, 08/12/2026): mostra os 3
 * comentários mais recentes da tarefa do cliente no ClickUp — o histórico
 * de decisões que a equipe já registra lá a cada alteração de conta.
 * Só leitura. Só aparece pra agência: `CockpitView` recebe `null` no link
 * compartilhado e não desenha nada.
 */
function formatCommentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.getTime() === 0) return "";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-sm text-overview-text-secondary">{children}</p>;
}

export function CockpitRecentCommentsCard({ result }: { result: ClickUpRecentCommentsResult }) {
  return (
    <section className={`rounded-lg border p-4 ${COCKPIT_CARD_CLASSES}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-overview-text-secondary">Últimos comentários</h2>
        {result.status === "ok" && (
          <a
            href={result.taskUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
          >
            Abrir no ClickUp
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </div>

      {result.status === "not_configured" && (
        <EmptyState>Integração com o ClickUp ainda não configurada (falta a variável CLICKUP_API_TOKEN na Vercel).</EmptyState>
      )}
      {result.status === "task_not_found" && (
        <EmptyState>Nenhuma tarefa com o nome &quot;{result.clientName}&quot; na lista Clientes do ClickUp.</EmptyState>
      )}
      {result.status === "error" && <EmptyState>Não foi possível carregar os comentários do ClickUp agora.</EmptyState>}
      {result.status === "ok" && result.comments.length === 0 && <EmptyState>Nenhum comentário na tarefa do cliente ainda.</EmptyState>}

      {result.status === "ok" && result.comments.length > 0 && (
        <ol className="mt-3 divide-y divide-overview-border">
          {result.comments.map((comment) => (
            <li key={comment.id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-sm font-semibold text-overview-text-primary">{comment.title}</p>
              {comment.preview.length > 0 && (
                <div className="mt-1 space-y-0.5 text-sm text-overview-text-secondary">
                  {comment.preview.map((line, index) => (
                    <p key={index} className="line-clamp-2">
                      {line}
                    </p>
                  ))}
                  {comment.truncated && <p className="text-overview-text-muted">…</p>}
                </div>
              )}
              <p className="mt-1.5 text-xs text-overview-text-muted">
                {comment.author}
                {formatCommentDate(comment.date) ? ` · ${formatCommentDate(comment.date)}` : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
