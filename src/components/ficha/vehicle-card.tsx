import Link from "next/link";
import type { ReactNode } from "react";
import { formatCop } from "@/lib/vehicles";

const km = (n: number | null) => (n == null ? "" : `${new Intl.NumberFormat("es-CO").format(n)} km`);

/** Tarjeta de vehículo para listados (red y Vitrina). */
export function VehicleCard({ href, title, price, year, mileage, place, photo, badge, footer }: {
  href?: string; title: string; price: number; year: number; mileage: number | null; place: string;
  photo: string | null; badge?: string; footer?: ReactNode;
}) {
  const body = (
    <>
      <div className="relative aspect-[4/3] bg-borde">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt={title} className="h-full w-full object-cover" loading="lazy" />
        )}
        {badge && <span className="absolute top-2 left-2 rounded-full bg-dec-bg px-2 py-0.5 text-xs font-semibold text-dec-fg">{badge}</span>}
      </div>
      <div className="flex flex-col gap-0.5 p-3">
        <p className="font-semibold leading-5">{title}</p>
        <p className="text-lg font-extrabold">{formatCop(price)}</p>
        <p className="text-sm text-niebla">{[year, km(mileage), place].filter(Boolean).join(" · ")}</p>
      </div>
    </>
  );
  return (
    <article className="flex flex-col overflow-hidden rounded-lg border border-borde bg-superficie">
      {href ? <Link href={href}>{body}</Link> : body}
      {footer && <div className="mt-auto border-t border-borde p-3">{footer}</div>}
    </article>
  );
}
