function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

export const publicEnv = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "",
};

/** Solo servidor. Nunca importar desde un componente cliente. */
export const serverEnv = {
  supabaseServiceRoleKey: () =>
    required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY),
  resendApiKey: process.env.RESEND_API_KEY || "",
  emailFrom: process.env.EMAIL_FROM || "",
  // Wompi: la llave pública y el ambiente son variables; los dos secretos se
  // cargan con `wrangler secret put` y nunca llegan al navegador.
  wompiEnv: (process.env.WOMPI_ENV === "production" ? "production" : "sandbox") as "sandbox" | "production",
  wompiPublicKey: process.env.WOMPI_PUBLIC_KEY || "",
  wompiIntegritySecret: process.env.WOMPI_INTEGRITY_SECRET || "",
  wompiEventsSecret: process.env.WOMPI_EVENTS_SECRET || "",
};
