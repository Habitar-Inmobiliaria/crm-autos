import type { Metadata } from "next";
import { AuthShell } from "@/components/ui";

export const metadata: Metadata = { title: "Plataforma en preparación" };

// La puerta legal falla cerrada: si falta un texto legal vigente que tu rol debe
// aceptar, no se puede entrar al panel. Lo resuelve el equipo de la plataforma.
export default function Page() {
  return (
    <AuthShell
      title="Estamos terminando de preparar la plataforma"
      subtitle="Aún no publicamos todos los documentos legales que debes aceptar antes de usar el panel. Tus datos están guardados; vuelve a intentarlo más tarde."
    >
      <form action="/auth/salir" method="post">
        <button type="submit" className="text-sm underline">Cerrar sesión</button>
      </form>
    </AuthShell>
  );
}
