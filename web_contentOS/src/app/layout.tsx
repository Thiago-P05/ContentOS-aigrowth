import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Content OS — Sistema Operativo para tu Contenido",
  description:
    "Gestiona todo tu contenido de redes sociales en un solo lugar. Analytics de Instagram y TikTok, agentes de IA especializados y calendario editorial. Implementación personalizada para tu marca o agencia.",
  keywords: [
    "content os",
    "sistema de contenido",
    "analytics instagram tiktok",
    "agentes ia contenido",
    "marketing digital",
    "gestión de contenido",
  ],
  openGraph: {
    title: "Content OS — Sistema Operativo para tu Contenido",
    description:
      "Analytics + IA + Planificación. Todo lo que necesitás para escalar tu contenido de manera estratégica.",
    type: "website",
    locale: "es_ES",
  },
  twitter: {
    card: "summary_large_image",
    title: "Content OS — Sistema Operativo para tu Contenido",
    description:
      "Analytics + IA + Planificación. Todo lo que necesitás para escalar tu contenido.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className="noise">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
