#!/usr/bin/env bash
# Falla si el nombre de marca aparece escrito fuera de los sitios permitidos.
# La marca aún no está registrada ante la SIC: debe poder cambiarse en un solo lugar.
# cloudflare-env.d.ts se genera desde wrangler.jsonc (`pnpm cf-typegen`), por eso se excluye.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="${1:-Garaje}"
hits=$(git ls-files | grep -vE '^(src/config/brand\.ts|\.env\.example|\.env\.production|wrangler\.jsonc|cloudflare-env\.d\.ts|README\.md|docs/|scripts/check-brand\.sh|supabase/tests/)' \
  | xargs grep -il -- "$NAME" 2>/dev/null || true)
if [ -n "$hits" ]; then
  echo "✘ La marca \"$NAME\" está escrita en archivos que no son la configuración:"; echo "$hits"; exit 1
fi
echo "✔ La marca solo vive en la configuración"
