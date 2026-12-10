"use client";

import type { UserRole } from "@/lib/supabase/database.types";
import type { AgencyTreeClient } from "@/lib/agency-accounts-tree";
import { TopBar } from "./top-bar";
import { WorkspaceProvider } from "@/components/workspace-drawer/workspace-provider";
import { WorkspaceTrigger } from "@/components/workspace-drawer/workspace-trigger";
import { WorkspaceDrawer } from "@/components/workspace-drawer/workspace-drawer";

/**
 * Barra no topo no lugar da Sidebar (pedido do usuário, 10/12/2026: "eu
 * nem uso nenhum dos menus do lado.. acho que só o dashboard mesmo"):
 *
 *   AppShell
 *   ├── TopBar   (sticky no topo: logo, cliente, Atualizar Meta, usuário)
 *   └── main     (conteúdo da rota, largura toda)
 *
 * O texto abaixo descreve a estrutura anterior, com Sidebar.
 *
 * Dono do estado do menu mobile, compartilhado entre o gatilho flutuante e
 * o drawer, ambos dentro da própria Sidebar.
 *
 * Hierarquia (Etapa Global UX Refinement 1.0 — a Top Bar global foi
 * removida; a Sidebar é agora o único elemento estrutural fixo, ocupando
 * 100% da altura da viewport):
 *
 *   AppShell
 *   └── Body              (linha: Sidebar + MainArea, sem cabeçalho acima)
 *       ├── Sidebar        (sticky, altura cheia, scroll próprio)
 *       └── MainArea       (ClientContextBar + conteúdo da rota)
 *
 * A página continua rolando normalmente (sem trocar pra um shell de altura
 * fixa) — Sidebar e ClientContextBar usam `position: sticky`, que preserva
 * âncoras (`#sprint-...`) e o comportamento nativo de scroll.
 *
 * MITZA 2.0 — Workspace Pessoal: `WorkspaceProvider` envolve tudo (persiste
 * entre navegações, já que este componente não desmonta ao trocar de rota)
 * e o gatilho + drawer ficam como irmãos da árvore Sidebar/MainArea, nunca
 * dentro dela — de propósito, pra nunca virarem parte da navegação
 * principal.
 */
export function AppShell({
  profile,
  walletClients,
  children,
}: {
  profile: { name: string; role: UserRole };
  /** MITZA ONE — Fase 2 (Fase 2.1: ativo-only): carteira já buscada/
   * ordenada pelo layout raiz (`loadAgencyAccountsTree()` +
   * `flattenAgencyTree`) — `AppShell` só repassa, nenhum dado novo nem
   * segunda consulta aqui. */
  walletClients: AgencyTreeClient[];
  /** Aba "Alertas": mesma disciplina — já buscado pelo layout raiz
   * (`countAlertsNeedingAttention`), só repassado até o selo do item
   * "Alertas" na Sidebar. */
  alertsNeedingAttention: number;
  children: React.ReactNode;
}) {
  return (
    <WorkspaceProvider>
      <div className="flex min-h-dvh flex-col">
        <TopBar profile={profile} walletClients={walletClients} />
        <main className="min-w-0 flex-1 bg-authenticated-bg">{children}</main>
      </div>
      <WorkspaceTrigger />
      <WorkspaceDrawer />
    </WorkspaceProvider>
  );
}
