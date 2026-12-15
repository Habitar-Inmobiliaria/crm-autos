import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_ORG_COOKIE, type Membership } from "@/lib/gate";
import { toCsv, toXlsx } from "@/lib/export";
import { commissionColumns, parseRange, type CommissionRow } from "@/lib/accounting-export";

/**
 * Descarga de comisiones de co-venta para el contador del aliado.
 * La base decide quién puede exportar (owner/admin con MFA) y registra cada
 * exportación en la bitácora; aquí solo se arma el archivo.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Inicia sesión", { status: 401 });

  const q = req.nextUrl.searchParams;
  const range = parseRange(q.get("desde"), q.get("hasta"));
  const format = q.get("formato") === "csv" ? "csv" : "xlsx";
  if (!range) return new NextResponse("Rango de fechas inválido (máximo un año)", { status: 400 });

  const { data: memberships } = await supabase.rpc("my_memberships");
  const list = (memberships ?? []) as Membership[];
  const cookieOrg = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  const active = list.find((m) => m.org_id === cookieOrg) ?? list[0];
  if (!active) return new NextResponse("Sin organización", { status: 403 });

  const { data, error } = await supabase.rpc("export_co_sale_commissions", {
    p_org: active.org_id, p_from: range.from, p_to: range.to,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "22023" ? 400 : 500;
    return new NextResponse(status === 500 ? "No se pudo exportar" : error.message, { status });
  }

  const rows = (data ?? []) as CommissionRow[];
  const base = `comisiones-${active.org_slug}-${range.from}-a-${range.to}`;
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (format === "csv") {
    return new NextResponse(toCsv(rows, commissionColumns), {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.csv"` },
    });
  }
  const xlsx = toXlsx(rows, commissionColumns, "Comisiones");
  return new NextResponse(new Blob([xlsx as BlobPart]), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${base}.xlsx"`,
    },
  });
}
