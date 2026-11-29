import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Entre Nós · Cinema privado",
  description: "Uma sala de cinema privada para assistir juntos durante a ligação.",
  referrer: "strict-origin-when-cross-origin",
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
