import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { formatCop } from "@/lib/vehicles";
import {
  PERIODS, formatDays, monthLabel, parsePeriod, periodRange,
  type InventoryStats, type PeriodKey,
} from "@/lib/stats";

export const metadata: Metadata = { title: "Estadísticas" };

const nf = new Intl.NumberFormat("es-CO");

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <Card className="flex flex-col gap-1">
      <p className="text-sm text-grafito">{label}</p>
      <p className="text-[28px] leading-9 font-bold tabular-nums">{value}</p>
      {note && <p className="text-xs text-niebla">{note}</p>}
    </Card>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ periodo?: string | string[] }> }) {
  const { supabase, active } = await requirePanelAccess();
  const period: PeriodKey = parsePeriod((await searchParams).periodo);
  const { from, to } = periodRange(period);

  const { data, error } = await supabase.rpc("org_inventory_stats", { p_org: active.org_id, p_from: from, p_to: to });
  if (error) throw error;
  const s = data as InventoryStats;

  const salidas = s.vendidos + s.retirados;
  const months = s.por_mes.slice(-12);
  const maxMonth = Math.max(1, ...months.map((m) => Math.max(m.entradas, m.vendidos + m.retirados)));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Estadísticas</h1>
        <nav aria-label="Periodo" className="flex flex-wrap gap-1 text-sm">
          {(Object.keys(PERIODS) as PeriodKey[]).map((k) => (
            <Link
              key={k}
              href={`/panel/estadisticas?periodo=${k}`}
              aria-current={k === period ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-md px-3 ${
                k === period ? "bg-asfalto text-white" : "border border-borde-fuerte bg-superficie hover:bg-fondo"
              }`}
            >
              {PERIODS[k]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Entradas" value={nf.format(s.entradas)} note="Vehículos que pasaron a disponible por primera vez" />
        <Kpi
          label="Salidas"
          value={nf.format(salidas)}
          note={`${nf.format(s.vendidos)} vendidos · ${nf.format(s.retirados)} retirados`}
        />
        <Kpi
          label="Tiempo promedio de venta"
          value={formatDays(s.dias_venta_promedio)}
          note={
            s.vendidos === 0
              ? "Aún no hay ventas en este periodo"
              : `Mediana ${formatDays(s.dias_venta_mediana)} · ${nf.format(s.vendidos)} ventas`
          }
        />
        <Kpi
          label="Inventario activo hoy"
          value={nf.format(s.activos)}
          note={`${nf.format(s.separados)} separados · ${nf.format(s.envejecidos)} con más de 60 días`}
        />
      </div>

      <Card>
        <p className="text-sm text-grafito">Valor publicado del inventario activo</p>
        <p className="text-[28px] leading-9 font-bold tabular-nums">{formatCop(s.valor_publicado_activo)}</p>
        <p className="text-xs text-niebla">
          Suma de los precios publicados hoy. No es el valor real de venta ni un dato contable.
        </p>
      </Card>

      <Card>
        <h2 className="mb-3 text-xl font-semibold">Entradas y salidas por mes</h2>
        {months.every((m) => m.entradas + m.vendidos + m.retirados === 0) ? (
          <p className="text-grafito">Sin movimientos en este periodo.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-niebla">
              <tr>
                <th className="py-1 pr-3 font-medium">Mes</th>
                <th className="py-1 pr-3 font-medium">Entradas</th>
                <th className="py-1 font-medium">Salidas (vendidos + retirados)</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const out = m.vendidos + m.retirados;
                return (
                  <tr key={m.mes} className="border-t border-borde">
                    <td className="py-2 pr-3 whitespace-nowrap">{monthLabel(m.mes)}</td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="h-3 rounded-sm bg-asfalto" style={{ width: `${(m.entradas / maxMonth) * 100}%`, minWidth: m.entradas ? 4 : 0 }} />
                        <span className="tabular-nums">{m.entradas}</span>
                      </div>
                    </td>
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3 rounded-sm bg-senal" style={{ width: `${(out / maxMonth) * 100}%`, minWidth: out ? 4 : 0 }} />
                        <span className="tabular-nums">{out}</span>
                        {out > 0 && <span className="text-xs text-niebla">({m.vendidos} v · {m.retirados} r)</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <p className="text-xs text-niebla">
        Datos de tu organización únicamente. El tiempo de venta cuenta desde que el vehículo quedó disponible hasta que
        se marcó vendido; un vehículo que vuelve de vendido a disponible no cuenta como venta.
        {s.vendidos_sin_fecha_entrada > 0 &&
          ` ${s.vendidos_sin_fecha_entrada} venta(s) no tienen fecha de entrada y no entran en el promedio.`}
      </p>
    </div>
  );
}
