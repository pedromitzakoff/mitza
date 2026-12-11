import assert from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let passed = 0;
function ok(label: string, condition: boolean) {
  assert.ok(condition, `FALHOU: ${label}`);
  passed++;
  console.log(`  ok ${label}`);
}
const load = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf8");

const shell = load("src", "app", "app-shell.tsx");
const bar = load("src", "app", "top-bar.tsx");
const clientLayout = load("src", "app", "clients", "[id]", "layout.tsx");

console.log("\nBarra no topo no lugar da lateral (pedido de 10/12/2026)\n");
ok("o shell usa a TopBar e não monta mais a Sidebar", shell.includes("<TopBar") && !shell.includes("<Sidebar"));
ok("a barra fica presa no topo", bar.includes("sticky top-0"));
ok("seletor de cliente abre o Dashboard do cliente (sem sub-rota)", bar.includes('buildWorkspaceHref(client.id, "", month)'));
ok("lembra o último cliente aberto, como a lateral fazia", bar.includes("setLastActiveClientId(pathnameClientId)"));
ok("Atualizar Meta só para admin", /profile\.role === "admin" && \([\s\S]{0,80}syncAllMetaAction/.test(bar));
ok("Configurações só para admin, Clientes e Sair para todos", /isAdmin && \([\s\S]{0,80}\/settings/.test(bar) && bar.includes('href="/clients"') && bar.includes("action={logout}"));
ok("nenhum menu de Anúncios/Metas/Dados/Alertas/Reports na barra", !/\/anuncios|\/metas|\/dados|\/alerts|\/reports/.test(bar));
ok("barra de abas do celular removida do workspace do cliente", !clientLayout.includes("<MobileTabBar"));

console.log(`\n${passed} verificações OK.\n`);

const cockpit = load("src", "app", "clients", "cockpit-view.tsx");
console.log("Avisos dentro dos cards, sem faixa (10/12/2026)\n");
ok("a faixa CockpitDiagnosticsCard saiu do Cockpit", !cockpit.includes("<CockpitDiagnosticsCard"));
ok("aviso de investimento vai no card de Investido", cockpit.includes("notices={notices.budget}"));
ok("aviso de custo vai no card de custo", cockpit.includes("notices={notices.cost}"));
ok("aviso de dados vai no card de Resultado", cockpit.includes("notices={notices.result}"));

const viewData = load("src", "lib", "cockpit-view-data.ts");
const evo = load("src", "app", "clients", "cockpit-evolution-section.tsx");
console.log("Clique no dia filtra o painel (11/12/2026)\n");
ok("?dia= só vale dentro do período escolhido", viewData.includes("dayParam >= queryFirstDay && dayParam <= queryLastDay"));
ok("cards e tabelas usam o dia; gráfico continua no período", viewData.includes("buildPerformanceReportData(supabase, clientId, { start: focusDay, end: focusDay })") && viewData.includes("listDatesInclusive(queryFirstDay, queryLastDay)"));
ok("com dia selecionado não há ritmo mensal", viewData.includes("periodResolved.isMonthAligned && !focusDay"));
ok("clicar de novo no mesmo dia volta ao período", evo.includes("const next = shownDay === date ? null : date;"));
ok("as duas rotas (agência e link do cliente) repassam ?dia=", load("src", "app", "r", "[token]", "page.tsx").includes("dia: dayParam") && load("src", "app", "clients", "[id]", "page.tsx").includes("dia: dayParam"));
ok("clique vale em qualquer ponto da coluna do dia, pela posição do clique (nunca o hover atrasado)", evo.includes("dayAtClientX(event.clientX)") && !evo.includes("hoveredIndexRef"));
ok("cards e tabela esmaecem no mesmo instante do clique (estado compartilhado com o gráfico)", cockpit.includes("<CockpitDayTransitionProvider focusDay={model.focusDay}>") && (cockpit.match(/<CockpitPendingArea>/g) ?? []).length === 2 && evo.includes("useCockpitDayTransition()"));
ok("clique fora das colunas, no card do gráfico, volta ao período (e Esc também)", evo.includes("onClick={handleSectionClick}") && evo.includes("event.stopPropagation();") && evo.includes('event.key === "Escape"'));
