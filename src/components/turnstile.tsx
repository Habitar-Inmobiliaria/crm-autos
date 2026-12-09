"use client";
import Script from "next/script";
import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void; "expired-callback"?: () => void; language?: string }) => string;
      reset: (id?: string) => void;
    };
  }
}

/**
 * Anti-bots de Cloudflare (gratis). Supabase Auth valida el token si en el
 * proyecto se activa "Bot and Abuse Protection" con la llave secreta de Turnstile.
 * Sin NEXT_PUBLIC_TURNSTILE_SITE_KEY no se muestra (desarrollo local).
 */
export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const rendered = useRef(false);

  const render = () => {
    if (!ref.current || !window.turnstile || rendered.current) return;
    rendered.current = true;
    window.turnstile.render(ref.current, {
      sitekey: siteKey,
      language: "es",
      callback: (t) => onToken(t),
      "expired-callback": () => onToken(null),
    });
  };

  useEffect(render);

  if (!siteKey) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onLoad={render} />
      <div ref={ref} className="min-h-[65px]" />
    </>
  );
}
