import type { Column } from "./export";

/** Fila que devuelve app.export_co_sale_commissions. */
export type CommissionRow = {
  codigo: string;
  fecha_cierre: string;
  estado: string;
  mi_rol: string;
  contraparte_nombre: string;
  contraparte_tipo_doc: string | null;
  contraparte_documento: string | null;
  contraparte_correo: string | null;
  contraparte_ciudad: string | null;
  placa: string;
  precio_final_cop: number | null;
  base_comision: string;
  comision_total_cop: number;
  valor_para_mi_cop: number;
  valor_para_contraparte_cop: number;
  facturacion: string;
};

export const commissionColumns: Column<CommissionRow>[] = [
  { header: "Código co-venta", value: (r) => r.codigo },
  { header: "Fecha de cierre", value: (r) => r.fecha_cierre },
  { header: "Estado", value: (r) => r.estado },
  { header: "Mi rol", value: (r) => r.mi_rol },
  { header: "Contraparte", value: (r) => r.contraparte_nombre },
  { header: "Tipo de documento", value: (r) => r.contraparte_tipo_doc },
  { header: "Número de documento", value: (r) => r.contraparte_documento },
  { header: "Correo contraparte", value: (r) => r.contraparte_correo },
  { header: "Ciudad (DIVIPOLA)", value: (r) => r.contraparte_ciudad },
  { header: "Placa", value: (r) => r.placa },
  { header: "Precio final (COP)", value: (r) => r.precio_final_cop },
  { header: "Base de la comisión", value: (r) => r.base_comision },
  { header: "Comisión total (COP)", value: (r) => r.comision_total_cop },
  { header: "Valor para mí (COP)", value: (r) => r.valor_para_mi_cop },
  { header: "Valor para la contraparte (COP)", value: (r) => r.valor_para_contraparte_cop },
  { header: "Facturación", value: (r) => r.facturacion },
];

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Valida el rango (máximo 366 días, como en la base). Devuelve null si no sirve. */
export function parseRange(from: string | null, to: string | null): { from: string; to: string } | null {
  if (!from || !to || !ISO.test(from) || !ISO.test(to)) return null;
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a || (b - a) / 86_400_000 > 366) return null;
  if (new Date(a).toISOString().slice(0, 10) !== from || new Date(b).toISOString().slice(0, 10) !== to) return null;
  return { from, to };
}

/** Mes anterior completo en hora de Colombia: el rango por defecto del formulario. */
export function previousMonth(now = new Date()): { from: string; to: string } {
  const bogota = new Date(now.getTime() - 5 * 3_600_000);
  const y = bogota.getUTCFullYear(), m = bogota.getUTCMonth();
  const first = new Date(Date.UTC(y, m - 1, 1)), last = new Date(Date.UTC(y, m, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}
