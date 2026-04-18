import { Link2, Database, LayoutDashboard } from "lucide-react";

const steps = [
  {
    number: "01",
    icon: Link2,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.08)",
    title: "Conectamos tus cuentas",
    description:
      "Integramos tu Instagram Business y TikTok al sistema mediante autenticación oficial. Sin acceso a contraseñas. Sin intermediarios.",
    detail: "OAuth oficial · Seguro · Sin contraseñas",
  },
  {
    number: "02",
    icon: Database,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    title: "Importamos todo el histórico",
    description:
      "El sistema procesa todo tu contenido publicado, calcula métricas derivadas y construye el contexto de tu marca para los agentes de IA.",
    detail: "Procesamiento en horas · Histórico completo · IA entrenada",
  },
  {
    number: "03",
    icon: LayoutDashboard,
    color: "#4ade80",
    bg: "rgba(74,222,128,0.08)",
    title: "Operás con tu sistema",
    description:
      "Tu dashboard personalizado está listo. Analytics, agentes de IA, calendario y biblioteca de contenido — todo configurado para tu marca.",
    detail: "Dashboard propio · Agentes activos · Soporte continuo",
  },
];

export default function HowItWorks() {
  return (
    <section className="section" id="how-it-works">
      <div className="container">
        {/* Header */}
        <div className="text-center mb-16 max-w-xl mx-auto">
          <div className="pill pill-cyan inline-flex mb-4">
            <span>Proceso</span>
          </div>
          <h2
            className="font-display font-bold mb-4"
            style={{ fontSize: "clamp(1.8rem, 4vw, 2.75rem)", letterSpacing: "-0.02em" }}
          >
            De cero a sistema{" "}
            <span className="gradient-text">en 3 pasos</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
            La implementación es rápida y está completamente a cargo de nuestro equipo.
            Vos solo conectás tus cuentas.
          </p>
        </div>

        {/* Steps */}
        <div className="relative">
          {/* Connecting line (desktop) */}
          <div
            className="hidden lg:block absolute top-16 left-0 right-0 h-px"
            style={{
              background: "linear-gradient(90deg, transparent, var(--border-strong), var(--border-strong), transparent)",
              margin: "0 17%",
              zIndex: 0,
            }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 relative z-10">
            {steps.map((step) => {
              const Icon = step.icon;
              return (
                <div key={step.number} className="flex flex-col items-center text-center lg:items-start lg:text-left">
                  {/* Number + icon */}
                  <div className="relative mb-6">
                    <div
                      className="w-14 h-14 rounded-2xl flex items-center justify-center"
                      style={{
                        background: step.bg,
                        border: `1px solid ${step.color}30`,
                      }}
                    >
                      <Icon size={22} style={{ color: step.color }} />
                    </div>
                    <div
                      className="absolute -top-2 -right-2 w-5 h-5 rounded-full flex items-center justify-center"
                      style={{
                        background: "var(--bg)",
                        border: `1px solid ${step.color}40`,
                      }}
                    >
                      <span
                        className="font-mono"
                        style={{ fontSize: "0.6rem", color: step.color, fontWeight: 600 }}
                      >
                        {step.number}
                      </span>
                    </div>
                  </div>

                  {/* Step number large */}
                  <div
                    className="font-display font-extrabold mb-1 leading-none"
                    style={{
                      fontSize: "0.7rem",
                      letterSpacing: "0.15em",
                      textTransform: "uppercase",
                      color: step.color,
                    }}
                  >
                    Paso {step.number}
                  </div>

                  <h3
                    className="font-display font-bold mb-2 mt-1"
                    style={{ fontSize: "1.15rem", letterSpacing: "-0.01em" }}
                  >
                    {step.title}
                  </h3>
                  <p
                    className="text-sm leading-relaxed mb-4"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {step.description}
                  </p>
                  <div
                    className="font-mono text-xs px-3 py-1.5 rounded-lg"
                    style={{
                      background: step.bg,
                      border: `1px solid ${step.color}20`,
                      color: step.color,
                    }}
                  >
                    {step.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Timeline note */}
        <div
          className="mt-12 rounded-2xl p-5 text-center"
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid var(--border)",
          }}
        >
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            <span className="font-semibold" style={{ color: "var(--text)" }}>
              Tiempo estimado de implementación: 3-7 días hábiles.
            </span>{" "}
            Incluye setup completo, configuración de agentes de IA con el brief de tu marca y onboarding.
          </p>
        </div>
      </div>
    </section>
  );
}
