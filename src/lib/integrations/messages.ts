/** Textos para la interfaz de mensajes y citas (sin dependencias de servidor). */
export const blockReasons: Record<string, string> = {
  canal_no_autorizado: "El cliente no autorizó este canal para mensajes comerciales (o escribió BAJA).",
  sin_autorizacion_habeas_data: "El cliente no autorizó recibir mensajes comerciales.",
  domingo_o_festivo: "Ley 2300: no se envían mensajes comerciales domingos ni festivos.",
  fuera_de_horario_sabado: "Ley 2300: los sábados solo de 8:00 a. m. a 3:00 p. m.",
  fuera_de_horario: "Ley 2300: de lunes a viernes solo de 7:00 a. m. a 7:00 p. m.",
  limite_semanal: "Ley 2300: ya le enviaste un mensaje comercial esta semana (por cualquier canal).",
};

export function messageDbError(e: { code?: string; message: string }): string {
  if (e.code === "P2300") {
    const reason = e.message.split(":").pop()?.trim() ?? "";
    return blockReasons[reason] ?? "Envío bloqueado por la Ley 2300.";
  }
  if (e.code === "42501") return "Tu rol no permite enviar mensajes";
  if (e.code === "P0001" || e.code === "P1581" || e.code === "22023") return e.message;
  return "No pudimos enviar. Intenta de nuevo o escribe a soporte.";
}

export const statusLabels: Record<string, string> = {
  en_cola: "En cola", enviado: "Enviado", entregado: "Entregado", leido: "Leído", fallido: "Falló", recibido: "Recibido", registrado: "Registrado a mano",
};

export const apptStatusLabels: Record<string, string> = {
  programada: "Programada", realizada: "Realizada", no_asistio: "No asistió", cancelada: "Cancelada",
};

/** "2026-12-18" + "15:30" en hora de Colombia (UTC−5, sin horario de verano). */
export function bogotaDate(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00-05:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
