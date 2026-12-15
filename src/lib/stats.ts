/** Periodos del panel de estadísticas. Fechas en hora de Colombia, intervalo [desde, hasta). */
export const PERIODS = {
  mes: "Este mes",
  "30": "Últimos 30 días",
  "90": "Últimos 90 días",
  "365": "Último año",
} as const;
export type PeriodKey = keyof typeof PERIODS;
export const DEFAULT_PERIOD: PeriodKey = "90";

export function parsePeriod(raw: string | string[] | undefined): PeriodKey {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v && v in PERIODS ? (v as PeriodKey) : DEFAULT_PERIOD;
}

/** Fecha de hoy en Bogotá como YYYY-MM-DD. */
export function todayInBogota(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Devuelve [desde, hasta) incluyendo el día de hoy. */
export function periodRange(key: PeriodKey, now = new Date()): { from: string; to: string } {
  const today = todayInBogota(now);
  const to = addDays(today, 1);
  if (key === "mes") return { from: `${today.slice(0, 8)}01`, to };
  return { from: addDays(today, -(Number(key) - 1)), to };
}

export type MonthRow = { mes: string; entradas: number; vendidos: number; retirados: number };
export type InventoryStats = {
  desde: string; hasta: string;
  entradas: number; vendidos: number; retirados: number;
  dias_venta_promedio: number | null; dias_venta_mediana: number | null;
  vendidos_sin_fecha_entrada: number;
  activos: number; separados: number; envejecidos: number;
  valor_publicado_activo: number;
  por_mes: MonthRow[];
};

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

export const formatDays = (n: number | null) =>
  n == null ? "—" : `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(n)} días`;
