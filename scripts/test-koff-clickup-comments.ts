import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findClientTask, normalizeClientName, summarizeCommentText, fetchClickUpRecentComments } from "../src/lib/clickup-recent-comments";

let passed = 0;
function ok(label: string, condition: boolean) {
  assert.ok(condition, `FALHOU: ${label}`);
  passed++;
  console.log(`  ok ${label}`);
}
const load = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf8");

async function main() {
  console.log("\nA — nomes e tarefa do cliente\n");
  ok("normaliza acento, caixa e espaços", normalizeClientName("  Judclass   Educação ") === "judclass educacao");
  const tasks = [{ name: "Judclass" }, { name: "Danielle Saqui" }, { name: "IC Imóveis" }, { name: "IC Imóveis - Lançamento" }];
  ok("nome igual vence", findClientTask(tasks, "judclass")?.name === "Judclass");
  ok("nome parcial único é aceito", findClientTask(tasks, "Danielle")?.name === "Danielle Saqui");
  ok("nome igual vence mesmo com outra tarefa parecida", findClientTask(tasks, "IC Imoveis")?.name === "IC Imóveis");
  ok("mais de uma parecida = ambíguo, nunca chuta", findClientTask([{ name: "Loja A" }, { name: "Loja A Filial" }], "Loja") === null);
  ok("nenhuma = null", findClientTask(tasks, "Outro Cliente") === null);

  console.log("\nB — texto do comentário\n");
  const summary = summarizeCommentText("08/12/2026 | META ADS | Orçamento · por Pedro 🚀\n\n**RESUMO**\nSubiu verba.\n\n**O QUE MUDOU**\n• A → B\n• C → D");
  ok("título = primeira linha, sem emoji", summary.title === "08/12/2026 | META ADS | Orçamento · por Pedro");
  ok("prévia sem linhas vazias e sem **", summary.preview[0] === "RESUMO" && summary.preview.length === 3);
  ok("marca quando há mais linhas", summary.truncated === true);
  ok("comentário vazio = título vazio", summarizeCommentText("  \n ").title === "");

  console.log("\nC — configuração e segurança\n");
  delete process.env.CLICKUP_API_TOKEN;
  ok("sem token = not_configured, sem chamar a API", (await fetchClickUpRecentComments("Judclass")).status === "not_configured");
  const viewData = load("src", "lib", "cockpit-view-data.ts");
  ok("só a agência busca comentários (link compartilhado recebe null)", viewData.includes('viewer.kind === "agency" ? fetchClickUpRecentComments(client.name) : Promise.resolve(null)'));
  const view = load("src", "app", "clients", "cockpit-view.tsx");
  ok("o cartão só é desenhado quando há resultado", view.includes("{model.recentComments && (") && view.includes("<CockpitRecentCommentsCard"));
  const lib = load("src", "lib", "clickup-recent-comments.ts");
  ok("módulo só lê (nenhum POST/PUT/DELETE)", !/method:\s*"(POST|PUT|DELETE)"/.test(lib));

  console.log(`\n${passed} verificações OK.\n`);
}
main();
