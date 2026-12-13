import { inputClass } from "@/components/ui";
import { vehicleClasses } from "@/lib/vehicles";
import type { VehicleFilters } from "@/lib/search";

/** Buscador por GET: funciona sin JavaScript y la URL se puede compartir. */
export function SearchForm({ f, action }: { f: VehicleFilters; action: string }) {
  return (
    <form action={action} method="get" className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
      <label className="col-span-2 sm:col-span-1">
        <span className="sr-only">Buscar marca o línea</span>
        <input name="q" defaultValue={f.q} placeholder="Ej. Mazda CX-5" className={inputClass} />
      </label>
      <label>
        <span className="sr-only">Tipo</span>
        <select name="clase" defaultValue={f.clase} className={inputClass}>
          <option value="">Todos los tipos</option>
          {Object.entries(vehicleClasses).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label>
        <span className="sr-only">Precio máximo</span>
        <input name="precioMax" defaultValue={f.precioMax ?? ""} inputMode="numeric" placeholder="Precio máx." className={inputClass} />
      </label>
      <label>
        <span className="sr-only">Año desde</span>
        <input name="anioMin" defaultValue={f.anioMin ?? ""} inputMode="numeric" placeholder="Año desde" className={inputClass} />
      </label>
      <button className="min-h-11 rounded-md bg-asfalto px-4 text-[15px] font-semibold text-white">Buscar</button>
    </form>
  );
}
