import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { appUrl, brand } from "@/config/brand";
import "./globals.css";

// Tipografía única de la marca (diseño v0.2): Plus Jakarta Sans, licencia OFL.
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: "Inventario, red de aliados y leads para compraventas y comisionistas de vehículos usados.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0F1B2D" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-CO" className={jakarta.variable}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
