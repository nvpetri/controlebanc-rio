import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Contas em Dia",
  description: "Suas contas, seu extrato e seus próximos vencimentos.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Contas em Dia", statusBarStyle: "black-translucent" },
  icons: {
    icon: "/favicon.svg",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1d2026",
  colorScheme: "dark",
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="pt-BR">
    <head>
      <link rel="manifest" href="/app.webmanifest" crossOrigin="use-credentials" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
    </head>
    <body>{children}</body>
  </html>;
}
