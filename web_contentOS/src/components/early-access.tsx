import { Star, Zap, Map, ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const perks = [
  {
    icon: Star,
    color: "#fbbf24",
    bg: "rgba(251,191,36,0.08)",
    title: "Precio de early adopter",
    description:
      "Los primeros clientes acceden a condiciones especiales que no estarán disponibles cuando el producto escale.",
  },
  {
    icon: Map,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.08)",
    title: "Influencia en el roadmap",
    description:
      "Tu feedback define qué se construye primero. Tenés acceso directo al equipo para proponer y priorizar funcionalidades.",
  },
  {
    icon: Zap,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    title: "Onboarding personalizado",
    description:
      "Implementación 1 a 1 con acompañamiento completo. No es self-service — es un sistema armado y configurado para vos.",
  },
];

export default function EarlyAccess() {
  return (
    <section className="section">
      <div className="container">
        <div
          className="rounded-3xl overflow-hidden relative"
          style={{
            background: "linear-gradient(135deg, rgba(108,71,255,0.08) 0%, rgba(0,212,255,0.05) 50%, rgba(74,222,128,0.04) 100%)",
            border: "1px solid rgba(108,71,255,0.2)",
          }}
        >
          {/* Background decoration */}
          <div
            className="absolute top-0 right-0 w-96 h-96 rounded-full pointer-events-none"
            style={{
              background: "radial-gradient(circle, rgba(108,71,255,0.08) 0%, transparent 70%)",
              transform: "translate(30%, -30%)",
            }}
          />

          <div className="relative z-10 p-10 lg:p-14">
            {/* Header */}
            <div className="max-w-2xl mb-10">
              <div className="pill pill-purple inline-flex mb-5">
                <span>✦ Early Access</span>
              </div>
              <h2
                className="font-display font-bold mb-4"
                style={{ fontSize: "clamp(1.8rem, 4vw, 2.5rem)", letterSpacing: "-0.02em" }}
              >
                Sé parte del{" "}
                <span className="gradient-text">primer círculo</span>
              </h2>
              <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
                Content OS está en sus primeras implementaciones. Somos honestos:
                esto es un producto nuevo y estamos construyéndolo con los primeros
                clientes. Eso tiene ventajas reales para quienes se suman ahora.
              </p>
            </div>

            {/* Stats */}
            <div className="flex flex-wrap gap-8 mb-10 pb-10" style={{ borderBottom: "1px solid var(--border)" }}>
              {[
                { value: "2", label: "Marcas activas", color: "#4ade80" },
                { value: "2026", label: "Año de lanzamiento", color: "#00d4ff" },
                { value: "Early", label: "Adopters disponibles", color: "#a78bfa" },
              ].map((stat) => (
                <div key={stat.label}>
                  <div
                    className="font-display font-extrabold text-3xl mb-0.5"
                    style={{ color: stat.color }}
                  >
                    {stat.value}
                  </div>
                  <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Perks */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
              {perks.map((perk) => {
                const Icon = perk.icon;
                return (
                  <div
                    key={perk.title}
                    className="glass-card p-5"
                    style={{ background: perk.bg }}
                  >
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center mb-3"
                      style={{ background: "rgba(0,0,0,0.3)" }}
                    >
                      <Icon size={16} style={{ color: perk.color }} />
                    </div>
                    <h3
                      className="font-display font-semibold mb-1.5"
                      style={{ fontSize: "0.9rem" }}
                    >
                      {perk.title}
                    </h3>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {perk.description}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* CTA */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <a
                href={CALENDLY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
                style={{ fontSize: "0.95rem", padding: "13px 28px" }}
              >
                Quiero ser early adopter
                <ArrowRight size={16} />
              </a>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Una llamada de 30 min · Sin compromiso · Implementación personalizada
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
