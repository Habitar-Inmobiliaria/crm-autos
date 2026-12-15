"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isActive, NAV_COLLAPSED_COOKIE, type NavGroup } from "@/config/nav";
import { Icon, type IconName } from "./icons";

type Props = {
  brandName: string;
  orgName: string;
  roleLabel: string;
  groups: NavGroup[];
  supportHref: string | null;
  isStaff: boolean;
  initialCollapsed: boolean;
  children: React.ReactNode;
};

/**
 * Armazón del panel: barra lateral fija y colapsable en escritorio (≥1024 px)
 * y cajón modal en móvil. El cajón usa <dialog> nativo: atrapa el foco,
 * cierra con Esc y devuelve el foco al botón que lo abrió.
 */
export function PanelShell(props: Props) {
  const { brandName, children, initialCollapsed } = props;
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const drawer = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  // Cerrar el cajón al navegar.
  useEffect(() => { drawer.current?.close(); }, [pathname]);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${NAV_COLLAPSED_COOKIE}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div className="min-h-dvh lg:flex">
      <a href="#contenido"
        className="sr-only z-50 rounded-md bg-senal px-4 py-2 font-semibold text-asfalto focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Saltar al contenido
      </a>

      {/* Móvil: barra superior con botón de menú */}
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-asfalto px-2 py-2 text-white lg:hidden">
        <button type="button" onClick={() => drawer.current?.showModal()}
          aria-haspopup="dialog" aria-controls="menu-movil"
          className="inline-flex size-11 items-center justify-center rounded-md hover:bg-white/10">
          <Icon name="menu" className="size-6" />
          <span className="sr-only">Abrir menú</span>
        </button>
        <Link href="/panel" className="font-titulo text-lg font-bold">{brandName}<span className="text-senal">.</span></Link>
        <span className="ml-auto truncate pr-2 text-sm text-white/75">{props.orgName}</span>
      </header>

      <dialog id="menu-movil" ref={drawer} aria-label="Menú"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        onClose={() => { document.documentElement.style.overflow = ""; }}
        onToggle={(e) => { if (e.currentTarget.open) document.documentElement.style.overflow = "hidden"; }}
        className="m-0 h-dvh max-h-none w-[min(18rem,85vw)] max-w-none bg-asfalto p-0 text-white backdrop:bg-asfalto/60
          transition-transform duration-[var(--g-dur-media)] ease-[var(--g-ease)] open:translate-x-0 starting:open:-translate-x-full lg:hidden">
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between px-4 py-3">
            <Link href="/panel" className="font-titulo text-lg font-bold">{brandName}<span className="text-senal">.</span></Link>
            <button type="button" onClick={() => drawer.current?.close()}
              className="inline-flex size-11 items-center justify-center rounded-md hover:bg-white/10">
              <Icon name="cerrar" />
              <span className="sr-only">Cerrar menú</span>
            </button>
          </div>
          <SidebarBody {...props} collapsed={false} pathname={pathname} />
        </div>
      </dialog>

      {/* Escritorio: barra lateral */}
      <aside
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col bg-asfalto text-white transition-[width] duration-[var(--g-dur-media)] ease-[var(--g-ease)] lg:flex ${collapsed ? "w-[72px]" : "w-64"}`}>
        <div className={`flex items-center py-3 ${collapsed ? "flex-col gap-2 px-2" : "justify-between px-4"}`}>
          <Link href="/panel" className="font-titulo text-lg font-bold" title={collapsed ? brandName : undefined}>
            {collapsed ? <>{brandName.charAt(0)}<span className="text-senal">.</span></> : <>{brandName}<span className="text-senal">.</span></>}
          </Link>
          <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-controls="barra-lateral"
            title={collapsed ? "Expandir menú" : "Contraer menú"}
            className="inline-flex size-11 items-center justify-center rounded-md text-white/75 hover:bg-white/10 hover:text-white">
            <Icon name={collapsed ? "expandir" : "colapsar"} />
            <span className="sr-only">{collapsed ? "Expandir menú" : "Contraer menú"}</span>
          </button>
        </div>
        <SidebarBody {...props} id="barra-lateral" collapsed={collapsed} pathname={pathname} />
      </aside>

      <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 outline-none">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">{children}</div>
      </main>
    </div>
  );
}

function SidebarBody({ id, groups, collapsed, pathname, supportHref, isStaff, orgName, roleLabel }:
  Props & { id?: string; collapsed: boolean; pathname: string }) {
  return (
    <div id={id} className="flex min-h-0 flex-1 flex-col">
      <nav aria-label="Principal" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g, i) => (
          <div key={g.label ?? i} className={i > 0 ? "mt-3" : ""}>
            {g.label && (collapsed
              ? <hr className="mx-2 mb-3 border-white/15" />
              : <h2 className="mb-1 px-3 text-xs font-semibold tracking-wide text-white/60 uppercase">{g.label}</h2>)}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((it) => (
                <li key={it.href}>
                  <NavLink href={it.href} icon={it.icon} label={it.label} collapsed={collapsed}
                    active={isActive(pathname, it.href)} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="mt-4">
          {collapsed
            ? <hr className="mx-2 mb-3 border-white/15" />
            : <h2 className="mb-1 px-3 text-xs font-semibold tracking-wide text-white/60 uppercase">Ayuda</h2>}
          <ul className="flex flex-col gap-0.5">
            {supportHref && (
              <li><NavLink href={supportHref} external icon="soporte" label="Soporte por WhatsApp" collapsed={collapsed} /></li>
            )}
            <li>
              <NavLink href="/panel/sugerencias" icon="sugerir" label="Sugerir funcionalidad" collapsed={collapsed}
                active={isActive(pathname, "/panel/sugerencias")} />
            </li>
            {isStaff && <li><NavLink href="/staff" icon="staff" label="Revisión (staff)" collapsed={collapsed} /></li>}
          </ul>
        </div>
      </nav>

      <div className="border-t border-white/15 px-3 py-2">
        <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : "px-3"}`}>
          {!collapsed && (
            <p className="min-w-0 flex-1 text-sm leading-5">
              <span className="block truncate font-semibold">{orgName}</span>
              <span className="block truncate text-white/70">{roleLabel}</span>
            </p>
          )}
          <form action="/auth/salir" method="post">
            <button title={collapsed ? "Salir" : undefined}
              className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm text-white/80 hover:bg-white/10 hover:text-white">
              <Icon name="salir" />
              <span className={collapsed ? "sr-only" : ""}>Salir</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function NavLink({ href, icon, label, collapsed, active = false, external = false }:
  { href: string; icon: IconName; label: string; collapsed: boolean; active?: boolean; external?: boolean }) {
  const cls = `relative flex min-h-11 items-center gap-3 lg:min-h-10 rounded-md text-[15px] transition-colors duration-[var(--g-dur-rapida)] ${
    collapsed ? "justify-center px-0" : "px-3"
  } ${active ? "bg-white/12 font-semibold text-white" : "text-white/80 hover:bg-white/8 hover:text-white"}`;
  const inner = (
    <>
      {active && <span aria-hidden="true" className="absolute top-2 bottom-2 left-0 w-1 rounded-full bg-senal" />}
      <Icon name={icon} />
      <span className={collapsed ? "sr-only" : "truncate"}>{label}</span>
    </>
  );
  if (external) {
    return <a href={href} target="_blank" rel="noopener" className={cls} title={collapsed ? label : undefined}>{inner}</a>;
  }
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cls} title={collapsed ? label : undefined}>
      {inner}
    </Link>
  );
}
