import { waLink } from "@/lib/whatsapp";

/**
 * Enlaces para compartir sin APIs pagas: cada red abre su propia pantalla de
 * compartir y la vista previa sale de los metadatos Open Graph de la ficha.
 * Instagram y TikTok no tienen enlace web para compartir: en el celular se
 * llega a ellos con el menú nativo (Web Share API).
 */
export type ShareTarget = "whatsapp" | "correo" | "facebook" | "x" | "linkedin" | "telegram";

export function shareLinks(url: string, title: string): Record<ShareTarget, string> {
  const u = encodeURIComponent(url);
  const text = `${title}\n${url}`;
  return {
    whatsapp: waLink(text),
    correo: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`Mira este vehículo:\n${text}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    x: `https://twitter.com/intent/tweet?url=${u}&text=${encodeURIComponent(title)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${encodeURIComponent(title)}`,
  };
}

export const shareLabels: Record<ShareTarget, string> = {
  whatsapp: "WhatsApp", correo: "Correo", facebook: "Facebook", x: "X", linkedin: "LinkedIn", telegram: "Telegram",
};
