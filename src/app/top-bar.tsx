"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Briefcase, ChevronDown, LogOut, RefreshCw, Settings } from "lucide-react";
import { logout } from "@/app/login/actions";
import { syncAllMetaAction } from "@/app/global-actions";
import { SubmitButton } from "@/app/submit-button";
import type { UserRole } from "@/lib/supabase/database.types";
import { filterAgencyTreeClients, type AgencyTreeClient } from "@/lib/agency-accounts-tree";
import { buildWorkspaceHref, resolveActiveClientIdFromPathname } from "@/lib/client-workspace-nav";
import { ClientAvatar } from "@/components/workspace/client-avatar";
import { getLastClientIdServerSnapshot, getLastClientIdSnapshot, setLastActiveClientId, subscribeToLastClientId } from "./sidebar";

/**
 * Barra no topo (pedido do usuário, 10/12/2026: "eu nem uso nenhum dos
 * menus do lado.. acho que só o dashboard mesmo"). Substitui a Sidebar:
 * logo KOFF, seletor de cliente (abre sempre o Dashboard do cliente
 * escolhido) e, à direita, "Atualizar Meta" (admin) e o menu do usuário
 * (Clientes, Configurações, Sair). Anúncios/Metas/Dados/Alertas/Reports
 * saem da navegação — as rotas continuam existindo (links de dentro do
 * Dashboard, como "Ver Metas", seguem funcionando).
 *
 * Mesma carteira de sempre (`walletClients`, buscada no layout raiz) e
 * mesma lembrança do último cliente aberto da Sidebar antiga
 * (`setLastActiveClientId`), pra páginas sem cliente na URL.
 */

const MENU_PANEL_CLASS = "mitza-menu-in absolute top-full z-50 mt-2 rounded-xl border border-sidebar-border bg-sidebar-surface p-2 shadow-[var(--shadow-float)]";

function ClientPicker({ activeClient, walletClients, month }: { activeClient: AgencyTreeClient | null; walletClients: AgencyTreeClient[]; month: string | null }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const filtered = useMemo(() => filterAgencyTreeClients(walletClients, query), [walletClients, query]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setQuery("");
    if (window.matchMedia("(min-width: 48rem)").matches) requestAnimationFrame(() => inputRef.current?.focus());
  }

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="mitza-pressable flex min-w-0 max-w-[60vw] items-center gap-2 rounded-full border border-sidebar-border py-1 pl-1 pr-3 text-left hover:bg-sidebar-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel md:max-w-xs"
      >
        {activeClient ? (
          <ClientAvatar name={activeClient.name} imageUrl={activeClient.avatarUrl} size="xs" />
        ) : (
          <Briefcase className="ml-1.5 h-4 w-4 shrink-0 text-sidebar-foreground-muted" aria-hidden="true" />
        )}
        <span className="min-w-0 truncate text-sm font-semibold text-sidebar-foreground">{activeClient?.name ?? "Escolher cliente"}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground-muted" aria-hidden="true" />
      </button>

      {open && (
        <>
          <button type="button" aria-label="Fechar" onClick={() => setOpen(false)} className="fixed inset-0 z-40 cursor-default" />
          <div className={`${MENU_PANEL_CLASS} left-0 w-[min(18rem,calc(100vw-1.5rem))]`}>
            <label className="sr-only" htmlFor="top-bar-client-search">
              Buscar cliente
            </label>
            <input
              ref={inputRef}
              id="top-bar-client-search"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar cliente..."
              className="w-full rounded-md border border-sidebar-border bg-transparent px-2 py-1.5 text-sm text-sidebar-foreground placeholder:text-sidebar-foreground-subtle outline-none focus:border-steel"
            />
            <ul role="listbox" aria-label="Clientes" className="mt-1.5 max-h-[60vh] overflow-y-auto">
              {filtered.map((client) => (
                <li key={client.id} role="option" aria-selected={client.id === activeClient?.id}>
                  <Link
                    href={buildWorkspaceHref(client.id, "", month)}
                    onClick={() => setOpen(false)}
                    className={`flex items-center gap-2 truncate rounded-md px-2 py-1.5 text-sm ${
                      client.id === activeClient?.id
                        ? "bg-sidebar-hover font-medium text-sidebar-foreground"
                        : "text-sidebar-foreground-secondary hover:bg-sidebar-hover hover:text-sidebar-foreground"
                    }`}
                  >
                    <ClientAvatar name={client.name} imageUrl={client.avatarUrl} size="xs" />
                    <span className="truncate">{client.name}</span>
                  </Link>
                </li>
              ))}
              {filtered.length === 0 && <li className="px-2 py-1.5 text-sm text-sidebar-foreground-subtle">Nenhum cliente encontrado.</li>}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

function UserMenu({ profile }: { profile: { name: string; role: UserRole } }) {
  const [open, setOpen] = useState(false);
  const isAdmin = profile.role === "admin";
  const initial = profile.name.trim().charAt(0).toUpperCase() || "?";
  const itemClass =
    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground-secondary hover:bg-sidebar-hover hover:text-sidebar-foreground";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menu do usuário"
        className="mitza-pressable flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-sidebar-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sidebar-search-surface text-xs font-semibold text-sidebar-foreground">{initial}</span>
        <span className="hidden text-sm font-medium text-sidebar-foreground md:inline">{profile.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-sidebar-foreground-muted" aria-hidden="true" />
      </button>

      {open && (
        <>
          <button type="button" aria-label="Fechar" onClick={() => setOpen(false)} className="fixed inset-0 z-40 cursor-default" />
          <div role="menu" className={`${MENU_PANEL_CLASS} right-0 w-56`}>
            <p className="truncate px-2 pb-1.5 pt-1 text-xs text-sidebar-foreground-muted">
              {profile.name} · {isAdmin ? "Admin" : "Gestor"}
            </p>
            <Link href="/clients" onClick={() => setOpen(false)} className={itemClass} role="menuitem">
              <Briefcase className="h-4 w-4 shrink-0" aria-hidden="true" />
              Clientes
            </Link>
            {isAdmin && (
              <Link href="/settings" onClick={() => setOpen(false)} className={itemClass} role="menuitem">
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                Configurações
              </Link>
            )}
            <div className="my-1 border-t border-sidebar-border" />
            <form action={logout}>
              <button type="submit" className={itemClass} role="menuitem">
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                Sair
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

function TopBarContent({
  profile,
  walletClients,
  month,
}: {
  profile: { name: string; role: UserRole };
  walletClients: AgencyTreeClient[];
  month: string | null;
}) {
  const pathname = usePathname();
  const pathnameClientId = resolveActiveClientIdFromPathname(pathname);
  const storedClientId = useSyncExternalStore(subscribeToLastClientId, getLastClientIdSnapshot, getLastClientIdServerSnapshot);
  const resolvedStoredClientId = storedClientId && walletClients.some((c) => c.id === storedClientId) ? storedClientId : null;
  const activeClientId = pathnameClientId ?? resolvedStoredClientId;
  const activeClient = activeClientId ? walletClients.find((c) => c.id === activeClientId) ?? null : null;

  useEffect(() => {
    if (pathnameClientId) setLastActiveClientId(pathnameClientId);
  }, [pathnameClientId]);

  const homeHref = activeClient ? buildWorkspaceHref(activeClient.id, "", month) : "/clients";

  return (
    <div className="mx-auto flex h-14 w-full items-center gap-3 px-3 md:gap-5 md:px-6">
      <Link href={homeHref} className="shrink-0 font-display text-xl leading-none tracking-tight text-sidebar-foreground" aria-label="KOFF, ir para o Dashboard">
        KOFF<span className="text-brand">.</span>
      </Link>
      <ClientPicker activeClient={activeClient} walletClients={walletClients} month={month} />

      <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-3">
        {profile.role === "admin" && (
          <form action={syncAllMetaAction}>
            <SubmitButton
              pendingChildren={
                <>
                  <RefreshCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span className="hidden md:inline">Atualizando...</span>
                </>
              }
              className="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-sidebar-foreground-secondary hover:bg-sidebar-hover hover:text-sidebar-foreground"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Atualizar Meta</span>
              <span className="sr-only md:hidden">Atualizar Meta (todos)</span>
            </SubmitButton>
          </form>
        )}
        <UserMenu profile={profile} />
      </div>
    </div>
  );
}

function TopBarMonthParam({ onMonth }: { onMonth: (month: string | null) => React.ReactNode }) {
  const searchParams = useSearchParams();
  return <>{onMonth(searchParams.get("month"))}</>;
}

export function TopBar({ profile, walletClients }: { profile: { name: string; role: UserRole }; walletClients: AgencyTreeClient[] }) {
  return (
    <header className="sticky top-0 z-30 bg-sidebar-surface">
      <Suspense fallback={<TopBarContent profile={profile} walletClients={walletClients} month={null} />}>
        <TopBarMonthParam onMonth={(month) => <TopBarContent profile={profile} walletClients={walletClients} month={month} />} />
      </Suspense>
    </header>
  );
}
