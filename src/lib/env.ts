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
  /** 32 bytes en base64 (`openssl rand -base64 32`). Cifra tokens de Google y WhatsApp. */
  integrationsKey: () => required("INTEGRATIONS_ENC_KEY", process.env.INTEGRATIONS_ENC_KEY),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  /** Secreto de la app de Meta: valida la firma X-Hub-Signature-256 del webhook. */
  whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || "",
  /** Texto que se pega en Meta al registrar el webhook (verificación GET). */
  whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN || "",
  whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION || "v24.0",
};
