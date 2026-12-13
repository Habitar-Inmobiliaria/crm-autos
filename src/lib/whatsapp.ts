/** Enlace wa.me con texto listo. Sin API de WhatsApp en el MVP. */
export function waLink(text: string, phoneE164?: string) {
  const to = phoneE164 ? phoneE164.replace(/[^0-9]/g, "") : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
