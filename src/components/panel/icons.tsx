import type { NavIcon } from "@/config/nav";

/** Íconos de trazo (24×24, 1.75 px). Decorativos: el texto del enlace da el nombre accesible. */
const paths: Record<NavIcon | "menu" | "cerrar" | "colapsar" | "expandir" | "soporte" | "sugerir" | "staff" | "salir", React.ReactNode> = {
  inicio: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M10 21v-6h4v6" /></>,
  leads: <><path d="M3 4h18l-7 8.5V19l-4 2v-8.5L3 4Z" /></>,
  contactos: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.8c1.8.7 3 2.4 3.5 5.2" /></>,
  tramites: <><path d="M14 3H6v18h12V7l-4-4Z" /><path d="M14 3v4h4" /><path d="m9 14 2 2 4-4" /></>,
  inventario: <><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v3H3z" /><circle cx="7.5" cy="13" r=".8" /><circle cx="16.5" cy="13" r=".8" /><path d="M5 11h14" /></>,
  estadisticas: <><path d="M4 20V4" /><path d="M4 20h16" /><path d="M8 16v-4" /><path d="M12 16V8" /><path d="M16 16v-6" /></>,
  red: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" /></>,
  aliados: <><path d="m11 17 2 2a1.4 1.4 0 0 0 2-2" /><path d="m14 14 2.5 2.5a1.4 1.4 0 0 0 2-2l-3.9-3.9a2 2 0 0 0-2.8 0l-.9.9a1.4 1.4 0 0 1-2-2l2.8-2.8a3.6 3.6 0 0 1 4.6-.4l.4.3a3 3 0 0 0 2.1.6H21" /><path d="M21 4v9h-2" /><path d="M3 4v9h2l5.5 5.5a1.4 1.4 0 0 0 2-2" /><path d="M3 5h7" /></>,
  empresa: <><path d="M4 21V5l8-2v18" /><path d="M12 9h8v12" /><path d="M2 21h20" /><path d="M8 8v.01M8 12v.01M8 16v.01M16 13v.01M16 17v.01" /></>,
  equipo: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  facturacion: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /><path d="M7 15h4" /></>,
  exportar: <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>,
  integraciones: <><path d="M9 3v4M15 3v4" /><path d="M7 7h10v4a5 5 0 0 1-10 0V7Z" /><path d="M12 16v5" /></>,
  menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  cerrar: <><path d="M6 6l12 12M18 6 6 18" /></>,
  colapsar: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /><path d="m15 10-2 2 2 2" /></>,
  expandir: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /><path d="m13 10 2 2-2 2" /></>,
  soporte: <><path d="M4 12a8 8 0 1 1 3.3 6.5L3 20l1.4-4.1A8 8 0 0 1 4 12Z" /></>,
  sugerir: <><path d="M9 18h6" /><path d="M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></>,
  staff: <><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z" /></>,
  salir: <><path d="M15 4h4v16h-4" /><path d="M10 8l-4 4 4 4" /><path d="M6 12h11" /></>,
};

export type IconName = keyof typeof paths;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      {paths[name]}
    </svg>
  );
}
