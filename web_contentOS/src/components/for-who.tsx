import { Building2, Store, Mic2, Briefcase, ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const profiles = [
  {
    icon: Building2,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.06)",
    border: "rgba(0,212,255,0.15)",
    name: "Agencias de Marketing",
    unlock: "Sistema unificado multi-cliente",
    description:
      "Gestioná todas las cuentas de tus clientes en un sistema centralizado. Analytics por marca, agentes entrenados por cuenta y reportes listos para presentar.",
    benefits: [
      "Un sistema por cada cliente que implementás",
      "Reportes automáticos con datos reales",
      "Agentes IA con brief específico por marca",
    ],
  },
  {
    icon: Store,
    color: "#4ade80",
    bg: "rgba(74,222,128,0.06)",
    border: "rgba(74,222,128,0.15)",
    name: "Marcas Medianas",
    unlock: "Tu propio sistema, no una herramienta genérica",
    description:
      "Un sistema operativo configurado para tu marca, tu audiencia y tu estrategia. Más potente que cualquier SaaS estándar porque está hecho para vos.",
    benefits: [
      "Dashboard con métricas que importan para tu negocio",
      "IA entrenada con el tono y contexto de tu marca",
      "Estrategia de contenido basada en tus propios datos",
    ],
  },
  {
    icon: Mic2,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.06)",
    border: "rgba(167,139,250,0.15)",
    name: "Creadores de Contenido",
    unlock: "De la intuición al sistema basado en datos",
    description:
      "Dejá de publicar por feeling. Entendé exactamente qué funciona en tu cuenta, potenciá tu contenido con IA y crecé de manera estratégica.",
    benefits: [
      "Entendé qué videos retienen vs los que pierden",
      "Ideas de contenido basadas en tus mejores posts",
      "Guiones y estructuras para escalar tu producción",
    ],
  },
  {
    icon: Briefcase,
    color: "#fbbf24",
    bg: "rgba(251,191,36,0.06)",
    border: "rgba(251,191,36,0.15)",
    name: "Freelancers de Contenido",
    unlock: "Trabajá como una agencia completa",
    description:
      "Ofrecé a tu cliente un nivel de servicio que antes era exclusivo de agencias grandes. Datos, estrategia e IA — todo desde tu operación individual.",
    benefits: [
      "Propuestas y reportes respaldados por datos",
      "Diferenciarte de otros freelancers del mercado",
      "Justificá tu valor con métricas concretas",
    ],
  },
];

export default function ForWho() {
  return (
    <section className="section" id="for-who">
      <div className="container">
        {/* Header */}
        <div className="text-center mb-16 max-w-2xl mx-auto">
          <div className="pill pill-green inline-flex mb-4">
            <span>¿Para quién es?</span>
          </div>
          <h2
            className="font-display font-bold mb-4"
            style={{ fontSize: "clamp(1.8rem, 4vw, 2.75rem)", letterSpacing: "-0.02em" }}
          >
            Para cualquier equipo{" "}
            <span className="gradient-text">que tome el contenido en serio</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
            Content OS se adapta a distintos modelos y tamaños. Lo implementamos
            a medida de cada perfil.
          </p>
        </div>

        {/* Profiles grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {profiles.map((profile) => {
            const Icon = profile.icon;
            return (
              <div
                key={profile.name}
                className="rounded-2xl p-7 flex flex-col gap-4 group"
                style={{
                  background: profile.bg,
                  border: `1px solid ${profile.border}`,
                  transition: "transform 0.2s ease",
                  cursor: "default",
                }}
              >
                {/* Header */}
                <div className="flex items-start gap-4">
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0"
                    style={{
                      background: "rgba(0,0,0,0.3)",
                      border: `1px solid ${profile.border}`,
                    }}
                  >
                    <Icon size={22} style={{ color: profile.color }} />
                  </div>
                  <div>
                    <h3
                      className="font-display font-bold mb-0.5"
                      style={{ fontSize: "1.05rem" }}
                    >
                      {profile.name}
                    </h3>
                    <div
                      className="font-mono text-xs"
                      style={{ color: profile.color }}
                    >
                      ✦ {profile.unlock}
                    </div>
                  </div>
                </div>

                {/* Description */}
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {profile.description}
                </p>

                {/* Benefits */}
                <ul className="space-y-1.5">
                  {profile.benefits.map((benefit) => (
                    <li key={benefit} className="flex items-start gap-2">
                      <ArrowRight
                        size={13}
                        className="flex-shrink-0 mt-0.5"
                        style={{ color: profile.color }}
                      />
                      <span
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {benefit}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Bottom CTA */}
        <div className="text-center mt-12">
          <p className="mb-4 text-sm" style={{ color: "var(--text-secondary)" }}>
            No estás seguro/a si Content OS es para vos?
          </p>
          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary inline-flex"
          >
            Contame tu caso en una llamada de 30 min
            <ArrowRight size={15} />
          </a>
        </div>
      </div>
    </section>
  );
}
