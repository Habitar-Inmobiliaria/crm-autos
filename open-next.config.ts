import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Sin caché incremental en R2 por ahora: el panel es dinámico y así no hay costo.
export default defineCloudflareConfig({});
