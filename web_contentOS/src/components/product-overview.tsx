import { BarChart2, CalendarDays, Sparkles, CheckCircle } from "lucide-react";

const pillars = [
  {
    icon: BarChart2,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.08)",
    border: "rgba(0,212,255,0.2)",
    label: "01 — Analiza",
    title: "Métricas reales en tiempo real",
    description:
      "Conectamos tus cuentas de Instagram y TikTok y centralizamos todas tus métricas: views, alcance, engagement, audiencia, retención y más.",
    points: ["Sincronización automática", "Histórico desde el primer Reel", "Comparativas entre contenidos"],
  },
  {
    icon: CalendarDays,
    color: "#4ade80",
    bg: "rgba(74,222,128,0.08)",
    border: "rgba(74,222,128,0.2)",
    label: "02 — Planifica",
    title: "Calendario editorial inteligente",
    description:
      "Organizá tu contenido en un calendario que entiende tus patrones. Schedulá publicaciones y visualizá tu estrategia de un vistazo.",
    points: ["Vista mensual y semanal", "Detección de patrones y hooks", "Planificación basada en datos"],
  },
  {
    icon: Sparkles,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    border: "rgba(167,139,250,0.2)",
    label: "03 — Crea",
    title: "Agentes de IA especializados",
    description:
      "Tres agentes de IA entrenados específicamente para el contenido: generan ideas, estructuran carruseles y escriben guiones de Reels.",
    points: ["Brainstormer con contexto de tus métricas", "Guionizador para Reels y TikToks", "Diseñador de carruseles"],
  },
];

export default function ProductOverview() {
  return (
    <section className="section" id="features">
      <div className="container">
        {/* Header */}
        <div className="text-center mb-16 max-w-2xl mx-auto">
          <div className="pill pill-purple inline-flex mb-4">
            <span>La solución</span>
          </div>
          <h2
            className="font-display font-bold mb-4"
            style={{ fontSize: "clamp(1.8rem, 4vw, 2.75rem)", letterSpacing: "-0.02em" }}
          >
            Content OS:{" "}
            <span className="gradient-text">el sistema que conecta todo</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
            No es otra herramienta de analytics. Es un sistema operativo completo
            para gestionar tu contenido — implementado y configurado a medida para
            tu marca o agencia.
          </p>
        </div>

        {/* Pillars */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.label}
                className="glass-card p-7 flex flex-col gap-5 group"
                style={{ transition: "box-shadow 0.3s ease" }}
              >
                {/* Icon */}
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center"
                  style={{ background: pillar.bg, border: `1px solid ${pillar.border}` }}
                >
                  <Icon size={22} style={{ color: pillar.color }} />
                </div>

                {/* Label */}
                <span
                  className="font-mono text-xs uppercase tracking-widest"
                  style={{ color: pillar.color }}
                >
                  {pillar.label}
                </span>

                {/* Title */}
                <div>
                  <h3
                    className="font-display font-bold mb-2"
                    style={{ fontSize: "1.2rem", letterSpacing: "-0.01em" }}
                  >
                    {pillar.title}
                  </h3>
                  <p
                    className="text-sm leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {pillar.description}
                  </p>
                </div>

                {/* Checklist */}
                <ul className="space-y-2 mt-auto">
                  {pillar.points.map((point) => (
                    <li key={point} className="flex items-start gap-2">
                      <CheckCircle
                        size={14}
                        className="flex-shrink-0 mt-0.5"
                        style={{ color: pillar.color }}
                      />
                      <span
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {point}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Banner */}
        <div
          className="mt-8 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4"
          style={{
            background: "rgba(108,71,255,0.06)",
            border: "1px solid rgba(108,71,255,0.2)",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(108,71,255,0.15)" }}
            >
              <CheckCircle size={16} style={{ color: "#a78bfa" }} />
            </div>
            <span className="text-sm font-medium">
              Implementación personalizada para tu empresa o agencia —{" "}
              <span style={{ color: "var(--text-muted)" }}>
                no es un SaaS genérico, es tu propio sistema
              </span>
            </span>
          </div>
          <a
            href="#how-it-works"
            className="text-sm font-semibold whitespace-nowrap"
            style={{ color: "#a78bfa" }}
          >
            Ver cómo funciona →
          </a>
        </div>
      </div>
    </section>
  );
}
