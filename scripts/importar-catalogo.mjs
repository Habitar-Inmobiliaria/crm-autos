#!/usr/bin/env node
/**
 * Convierte un CSV de versiones de vehículos en una llamada SQL a
 * app.import_catalog_versions. Úsalo SOLO con una fuente que tengas
 * derecho a usar comercialmente (licencia escrita de Fasecolda u otra).
 *
 *   node scripts/importar-catalogo.mjs guia.csv fasecolda 2026-12 | psql "$SUPABASE_DB_URL"
 *
 * Columnas (encabezado, sin importar mayúsculas ni tildes; separador , o ;):
 *   marca, linea, version, anio_desde, anio_hasta, codigo,
 *   carroceria, cilindraje, combustible, transmision, traccion
 */
import { readFileSync } from "node:fs";

const [, , file, source, sourceVersion] = process.argv;
if (!file || !source || !sourceVersion) {
  console.error("Uso: node scripts/importar-catalogo.mjs <archivo.csv> <fuente> <versión-de-la-fuente>");
  process.exit(1);
}

const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/\s+/g, "_");
const ALIASES = { anio_desde: ["anio_desde", "ano_desde", "desde", "ano_inicial"], anio_hasta: ["anio_hasta", "ano_hasta", "hasta", "ano_final"], linea: ["linea", "referencia1"], version: ["version", "referencia2", "referencia"], codigo: ["codigo", "codigo_fasecolda", "cod_fasecolda"], marca: ["marca"] };

export function parseCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const sep = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  const header = rows.shift().map(norm);
  const col = (name) => {
    for (const a of ALIASES[name] ?? [name]) { const i = header.indexOf(a); if (i >= 0) return i; }
    return -1;
  };
  const fields = ["marca", "linea", "version", "anio_desde", "anio_hasta", "codigo", "carroceria", "cilindraje", "combustible", "transmision", "traccion"];
  const idx = Object.fromEntries(fields.map((f) => [f, col(f)]));
  for (const req of ["marca", "linea", "version", "codigo"]) {
    if (idx[req] < 0) throw new Error(`Falta la columna obligatoria "${req}"`);
  }
  return rows.map((r) => Object.fromEntries(fields.filter((f) => idx[f] >= 0).map((f) => [f, (r[idx[f]] ?? "").trim()])));
}

const rows = parseCsv(readFileSync(file, "utf8").replace(/^﻿/, ""));
const json = JSON.stringify(rows);
const tag = "$imp$";
if (json.includes(tag) || source.includes("'") || sourceVersion.includes("'")) throw new Error("Entrada inválida");
process.stdout.write(
  `set role service_role;\nselect * from app.import_catalog_versions(${tag}${json}${tag}::jsonb, '${source}', '${sourceVersion}');\n`,
);
console.error(`${rows.length} filas leídas de ${file}`);
