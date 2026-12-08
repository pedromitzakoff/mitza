/**
 * "Últimos comentários" do Cockpit (pedido explícito do usuário, 08/12/2026):
 * a agência registra cada alteração de conta como comentário na tarefa do
 * cliente no ClickUp (Espaço "Operação" > "Gestão de Tráfego" > lista
 * "Clientes" > tarefa com o nome do cliente). Este módulo só LÊ esses
 * comentários pra mostrar no painel — nunca escreve no ClickUp.
 *
 * Só para a agência: os comentários têm informação interna (saldo, IDs,
 * pendências da equipe), então quem monta o Cockpit nunca chama isto no
 * link compartilhado com o cliente (`viewer.kind === "shared"`).
 *
 * Configuração (variáveis de ambiente da Vercel):
 * - `CLICKUP_API_TOKEN`: token pessoal do ClickUp (Settings > Apps > API Token).
 * - `CLICKUP_CLIENTS_LIST_ID`: opcional, id da lista "Clientes" (padrão abaixo).
 *
 * Nunca lança: qualquer falha vira um `status` que o cartão explica, e a
 * tela carrega normalmente.
 */

const CLICKUP_API = "https://api.clickup.com/api/v2";
const DEFAULT_CLIENTS_LIST_ID = "901423400740";
const REQUEST_TIMEOUT_MS = 5000;
/** Comentários mudam ao longo do dia; 5 minutos de cache evita bater na API
 * do ClickUp a cada abertura do painel. */
const REVALIDATE_SECONDS = 300;

export interface ClickUpRecentComment {
  id: string;
  /** ISO 8601 — o cartão formata. */
  date: string;
  author: string;
  /** Primeira linha não vazia, sem emojis (Brand Book: sem emojis). */
  title: string;
  /** Até `BODY_PREVIEW_LINES` linhas seguintes, sem linhas em branco. */
  preview: string[];
  /** `true` quando o comentário tem mais linhas do que o preview mostra. */
  truncated: boolean;
}

export type ClickUpRecentCommentsResult =
  | { status: "ok"; taskUrl: string; comments: ClickUpRecentComment[] }
  | { status: "not_configured" }
  | { status: "task_not_found"; clientName: string }
  | { status: "error" };

const BODY_PREVIEW_LINES = 3;

/** Núcleo puro: compara nomes sem acento, caixa ou espaços extras. */
export function normalizeClientName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Núcleo puro: acha a tarefa do cliente pelo nome. Nome igual vence; sem
 * igual, aceita uma única tarefa que contenha o nome (ou vice-versa). Mais
 * de uma parecida = ambíguo = não encontrada (nunca chuta). */
export function findClientTask<T extends { name: string }>(tasks: T[], clientName: string): T | null {
  const target = normalizeClientName(clientName);
  if (!target) return null;
  const exact = tasks.filter((task) => normalizeClientName(task.name) === target);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = tasks.filter((task) => {
    const name = normalizeClientName(task.name);
    return name.includes(target) || target.includes(name);
  });
  return partial.length === 1 ? partial[0] : null;
}

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** Núcleo puro: transforma o texto do comentário em título + prévia. */
export function summarizeCommentText(text: string): { title: string; preview: string[]; truncated: boolean } {
  const lines = text
    .split("\n")
    .map((line) => line.replace(EMOJI_PATTERN, "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
  const [title = "", ...rest] = lines;
  return { title, preview: rest.slice(0, BODY_PREVIEW_LINES), truncated: rest.length > BODY_PREVIEW_LINES };
}

async function clickUpGet<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${CLICKUP_API}${path}`, {
    headers: { Authorization: token },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    next: { revalidate: REVALIDATE_SECONDS },
  });
  if (!response.ok) throw new Error(`ClickUp ${response.status} em ${path}`);
  return (await response.json()) as T;
}

interface ClickUpTaskRow {
  id: string;
  name: string;
  url: string;
}

async function listClientTasks(listId: string, token: string): Promise<ClickUpTaskRow[]> {
  const tasks: ClickUpTaskRow[] = [];
  // A API devolve 100 tarefas por página; a lista de clientes cabe em poucas.
  for (let page = 0; page < 10; page++) {
    const data = await clickUpGet<{ tasks?: ClickUpTaskRow[]; last_page?: boolean }>(
      `/list/${listId}/task?page=${page}&include_closed=true&subtasks=false`,
      token,
    );
    const pageTasks = data.tasks ?? [];
    tasks.push(...pageTasks.map((task) => ({ id: task.id, name: task.name, url: task.url })));
    if (data.last_page || pageTasks.length === 0) break;
  }
  return tasks;
}

interface ClickUpCommentRow {
  id: string;
  comment_text?: string;
  date?: string;
  user?: { username?: string };
}

export async function fetchClickUpRecentComments(clientName: string, limit = 3): Promise<ClickUpRecentCommentsResult> {
  const token = process.env.CLICKUP_API_TOKEN;
  if (!token) return { status: "not_configured" };
  const listId = process.env.CLICKUP_CLIENTS_LIST_ID || DEFAULT_CLIENTS_LIST_ID;

  try {
    const task = findClientTask(await listClientTasks(listId, token), clientName);
    if (!task) return { status: "task_not_found", clientName };

    // A API devolve os comentários do mais novo pro mais antigo.
    const data = await clickUpGet<{ comments?: ClickUpCommentRow[] }>(`/task/${task.id}/comment`, token);
    const comments: ClickUpRecentComment[] = [];
    for (const row of data.comments ?? []) {
      const summary = summarizeCommentText(row.comment_text ?? "");
      if (!summary.title) continue;
      const millis = Number(row.date);
      comments.push({
        id: row.id,
        date: Number.isFinite(millis) ? new Date(millis).toISOString() : new Date(0).toISOString(),
        author: row.user?.username ?? "Equipe",
        ...summary,
      });
      if (comments.length >= limit) break;
    }
    return { status: "ok", taskUrl: task.url, comments };
  } catch (err) {
    console.error(`[fetchClickUpRecentComments] falha ao ler comentários do ClickUp (cliente "${clientName}"):`, err);
    return { status: "error" };
  }
}
