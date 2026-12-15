/**
 * Menú lateral del panel. ÚNICO lugar donde se declaran las secciones.
 *
 * Para agregar una pantalla nueva basta con una línea en el grupo que le
 * corresponde; el layout y el cajón móvil la toman solos. `onlyManagers`
 * la oculta a quien no puede administrar el equipo (asesor, solo lectura).
 * La seguridad real sigue en la base (RLS): esto solo decide qué se muestra.
 */
export type NavIcon =
  | "inicio" | "leads" | "contactos" | "tramites" | "inventario" | "estadisticas"
  | "red" | "aliados" | "empresa" | "equipo" | "facturacion" | "exportar" | "integraciones";

export type NavItem = { href: string; label: string; icon: NavIcon; onlyManagers?: boolean };
export type NavGroup = { label: string | null; items: NavItem[] };

export const panelNav: NavGroup[] = [
  { label: null, items: [{ href: "/panel", label: "Inicio", icon: "inicio" }] },
  {
    label: "Ventas",
    items: [
      { href: "/panel/leads", label: "Leads", icon: "leads" },
      { href: "/panel/contactos", label: "Contactos", icon: "contactos" },
      { href: "/panel/tickets", label: "Trámites", icon: "tramites" },
    ],
  },
  {
    label: "Inventario",
    items: [
      { href: "/panel/inventario", label: "Mis vehículos", icon: "inventario" },
      { href: "/panel/estadisticas", label: "Estadísticas", icon: "estadisticas" },
    ],
  },
  {
    label: "Red",
    items: [
      { href: "/panel/red", label: "Vehículos de la red", icon: "red" },
      { href: "/panel/aliados", label: "Aliados", icon: "aliados" },
    ],
  },
  {
    label: "Administración",
    items: [
      { href: "/panel/empresa", label: "Empresa", icon: "empresa" },
      { href: "/panel/equipo", label: "Equipo", icon: "equipo", onlyManagers: true },
      { href: "/panel/facturacion", label: "Facturación", icon: "facturacion" },
    ],
  },
];

/** Activo si es la ruta exacta o una subruta (Inicio solo en exacta). */
export function isActive(pathname: string, href: string) {
  if (href === "/panel") return pathname === "/panel";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Cookie que recuerda la barra colapsada (se lee en el servidor para no parpadear). */
export const NAV_COLLAPSED_COOKIE = "nav";
