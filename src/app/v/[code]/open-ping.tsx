"use client";
import { useEffect } from "react";
import { registerOpen } from "./actions";

export function OpenPing({ code }: { code: string }) {
  useEffect(() => {
    const key = `abierto:${code}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    void registerOpen(code);
  }, [code]);
  return null;
}
