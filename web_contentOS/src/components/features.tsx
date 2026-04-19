import {
  TrendingUp,
  Library,
  Users,
  Lightbulb,
  CalendarDays,
  Swords,
} from "lucide-react";

const features = [
  {
    icon: TrendingUp,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.08)",
    title: "Analytics multi-plataforma",
    description:
      "Métricas unificadas de Instagram y TikTok: views, alcance, engagement rate, retención, interacciones y más en un solo dashboard.",
  },
  {
    icon: Library,
    color: "#4ade80",
    bg: "rgba(74,222,128,0.08)",
    title: "Biblioteca de contenido",
    description:
      "Todo tu contenido publicado en un solo lugar, con filtros por rendimiento, formato, fecha y plataforma. Nunca más buscás en el feed.",
  },
  {
    icon: Users,
    color: "#f472b6",
    bg: "rgba(244,114,182,0.08)",
    title: "Métricas de audiencia",
    description:
      "Demografía, horarios de mayor actividad, seguidores ganados por contenido. Conocé a tu audiencia con datos reales.",
  },
  {
    icon: Lightbulb,
    color: "#fbbf24",
    bg: "rgba(251,191,36,0.08)",
    title: "Detección de hooks y patrones",
    description:
      "El sistema detecta automáticamente los hooks, formatos y temas que mejor funcionan en tu cuenta. Aprendizaje continuo.",
  },
  {
    icon: CalendarDays,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    title: "Calendario editorial",
    description:
      "Planificá y visualizá tu estrategia de contenido. Vista mensual y semanal con indicadores de performance por día.",
  },
  {
    icon: Swords,
    color: "#fb923c",
    bg: "rgba(251,146,60,0.08)",
    title: "Análisis competitivo",
    description:
      "Seguí el contenido de la competencia, identificá sus mejores estrategias y encontrá oportunidades de diferenciación.",
  },
];

export default function Features() {
  return (
    <section className="section" style={{ paddingTop: 0 }}>
      <div className="container">
        <div className="text-center mb-12 max-w-xl mx-auto">
          <h2
            className="font-display font-bold mb-3"
            style={{ fontSize: "clamp(1.6rem, 3.5vw, 2.25rem)", letterSpacing: "-0.02em" }}
          >
            Todo lo que necesitás,{" "}
            <span className="gradient-text">nada que sobre</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.95rem", lineHeight: 1.7 }}>
            Cada módulo está diseñado para resolver un problema real del día a día de un equipo de contenido.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="glass-card p-5 group"
                style={{ cursor: "default" }}
              >
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                  style={{ background: feat.bg }}
                >
                  <Icon size={18} style={{ color: feat.color }} />
                </div>
                <h3
                  className="font-display font-semibold mb-1.5"
                  style={{ fontSize: "0.95rem" }}
                >
                  {feat.title}
                </h3>
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {feat.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
