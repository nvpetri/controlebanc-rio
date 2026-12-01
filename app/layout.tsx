import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Contas em Dia",
  description: "Suas contas, seu extrato e seus próximos vencimentos.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
