import { AlertTriangle, Inbox, BarChart, Layers } from "lucide-react";

const pains = [
  {
    icon: BarChart,
    color: "#f472b6",
    bg: "rgba(244,114,182,0.08)",
    title: "Publicás sin saber qué funcionó",
    description:
      "Los números están en tres apps distintas. Nunca tenés el panorama completo de qué contenido realmente movió la aguja.",
  },
  {
    icon: Inbox,
    color: "#fbbf24",
    bg: "rgba(251,191,36,0.08)",
    title: "Tus ideas se pierden en notas y chats",
    description:
      "Tenés ideas en WhatsApp, Google Docs, notas del cel. Cuando llega el momento de crear, ya no sabés dónde está qué.",
  },
  {
    icon: AlertTriangle,
    color: "#f87171",
    bg: "rgba(248,113,113,0.08)",
    title: "Publicás por inercia, no por estrategia",
    description:
      "Sin datos reales y sin sistema, cada publicación es un shot en la oscuridad. No hay aprendizaje acumulado.",
  },
  {
    icon: Layers,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    title: "Análisis, guiones y diseño: todo desconectado",
    description:
      "Cada área del contenido vive en silos. No hay un sistema que una las métricas con la creación del próximo contenido.",
  },
];

export default function Pain() {
  return (
    <section className="section">
      <div className="container">
        {/* Header */}
        <div className="text-center mb-16 max-w-2xl mx-auto">
          <div className="pill pill-pink inline-flex mb-4">
            <span>El problema</span>
          </div>
          <h2
            className="font-display font-bold mb-4"
            style={{ fontSize: "clamp(1.8rem, 4vw, 2.75rem)", letterSpacing: "-0.02em" }}
          >
            Crear contenido sin sistema{" "}
            <span className="gradient-text">es trabajar el doble</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
            La mayoría de marcas y agencias invierten horas en contenido sin
            saber exactamente qué funciona ni por qué.
          </p>
        </div>

        {/* Pain grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pains.map((pain) => {
            const Icon = pain.icon;
            return (
              <div
                key={pain.title}
                className="glass-card p-6 flex gap-4"
                style={{ cursor: "default" }}
              >
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
                  style={{ background: pain.bg }}
                >
                  <Icon size={18} style={{ color: pain.color }} />
                </div>
                <div>
                  <h3
                    className="font-display font-semibold mb-1.5"
                    style={{ fontSize: "1rem" }}
                  >
                    {pain.title}
                  </h3>
                  <p
                    className="text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {pain.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Transition line */}
        <div className="flex items-center gap-4 mt-16 max-w-md mx-auto">
          <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
          <span
            className="font-display text-sm font-semibold px-4"
            style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}
          >
            ¿Y si todo eso tuviese solución?
          </span>
          <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
        </div>
      </div>
    </section>
  );
}
