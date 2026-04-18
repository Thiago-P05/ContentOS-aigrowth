import { Lightbulb, Layout, Film, Clock, Video } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const agents = [
  {
    id: "brainstormer",
    icon: Lightbulb,
    color: "#fbbf24",
    bg: "rgba(251,191,36,0.08)",
    border: "rgba(251,191,36,0.2)",
    gradient: "linear-gradient(135deg, rgba(251,191,36,0.1), rgba(251,191,36,0.02))",
    name: "Brainstormer",
    tagline: "Agente de Ideas",
    description:
      "Genera ideas de contenido basadas en tus métricas reales. Analiza qué temas, hooks y formatos funcionaron mejor en tu cuenta y propone el próximo contenido con contexto.",
    capabilities: [
      "Ideas basadas en tu rendimiento histórico",
      "Detección de tendencias en tu nicho",
      "Títulos y hooks para captar atención",
      "Variaciones de contenidos exitosos",
    ],
    sample: '"Tus últimos 3 tutoriales tuvieron +89% más views que el promedio. Acá van 5 ideas similares para esta semana..."',
  },
  {
    id: "designer",
    icon: Layout,
    color: "#00d4ff",
    bg: "rgba(0,212,255,0.08)",
    border: "rgba(0,212,255,0.2)",
    gradient: "linear-gradient(135deg, rgba(0,212,255,0.1), rgba(0,212,255,0.02))",
    name: "Diseñador de Carruseles",
    tagline: "Agente de Estructura",
    description:
      "Estructura y planifica tus carruseles de Instagram y TikTok. Define el flujo narrativo, los slides clave y los CTAs para maximizar el engagement y saves.",
    capabilities: [
      "Estructura slide a slide",
      "Hook de apertura optimizado",
      "Flujo narrativo con retención",
      "CTA estratégico por tipo de objetivo",
    ],
    sample: '"Carrusel de 8 slides sobre [tema]: Slide 1 (hook), Slides 2-6 (contenido), Slide 7 (recapitulación), Slide 8 (CTA)..."',
  },
  {
    id: "scriptwriter",
    icon: Film,
    color: "#a78bfa",
    bg: "rgba(167,139,250,0.08)",
    border: "rgba(167,139,250,0.2)",
    gradient: "linear-gradient(135deg, rgba(167,139,250,0.1), rgba(167,139,250,0.02))",
    name: "Guionizador",
    tagline: "Agente de Guiones",
    description:
      "Escribe guiones completos para Reels y TikToks. Desde el hook del segundo 0 hasta el CTA final, con timings y notas de presentación incluidas.",
    capabilities: [
      "Guiones de 30s, 60s y 90s",
      "Hook en los primeros 3 segundos",
      "Estructura de retención nativa",
      "Notas de presentación y tone of voice",
    ],
    sample: '"[0-3s] Hook: \'La mayoría falla en esto...\' [3-45s] Desarrollo: ... [45-60s] CTA: \'Guardalo para cuando lo necesités\'"',
  },
];

const comingSoon = [
  { icon: Clock, label: "Captions para clips", color: "#4ade80" },
  { icon: Video, label: "Clonación de avatar IA", color: "#f472b6" },
];

export default function Agents() {
  return (
    <section className="section" id="agents">
      <div className="container">
        {/* Header */}
        <div className="text-center mb-16 max-w-2xl mx-auto">
          <div className="pill pill-purple inline-flex mb-4">
            <span>✦ Agentes de IA</span>
          </div>
          <h2
            className="font-display font-bold mb-4"
            style={{ fontSize: "clamp(1.8rem, 4vw, 2.75rem)", letterSpacing: "-0.02em" }}
          >
            Tu equipo de IA{" "}
            <span className="gradient-text">especializado en contenido</span>
          </h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem", lineHeight: 1.7 }}>
            Tres agentes entrenados para las áreas clave del content marketing.
            Cada uno con acceso al contexto de tu marca y tus métricas.
          </p>
        </div>

        {/* Agents grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-8">
          {agents.map((agent) => {
            const Icon = agent.icon;
            return (
              <div
                key={agent.id}
                className="rounded-2xl p-6 flex flex-col gap-5 group"
                style={{
                  background: agent.gradient,
                  border: `1px solid ${agent.border}`,
                  transition: "transform 0.2s ease, box-shadow 0.2s ease",
                  cursor: "default",
                }}
              >
                {/* Icon + label */}
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center"
                    style={{ background: agent.bg, border: `1px solid ${agent.border}` }}
                  >
                    <Icon size={20} style={{ color: agent.color }} />
                  </div>
                  <div>
                    <div
                      className="font-display font-bold"
                      style={{ fontSize: "1rem" }}
                    >
                      {agent.name}
                    </div>
                    <div
                      className="font-mono text-xs"
                      style={{ color: agent.color }}
                    >
                      {agent.tagline}
                    </div>
                  </div>
                </div>

                {/* Description */}
                <p
                  className="text-sm leading-relaxed"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {agent.description}
                </p>

                {/* Capabilities */}
                <ul className="space-y-1.5">
                  {agent.capabilities.map((cap) => (
                    <li key={cap} className="flex items-start gap-2">
                      <span
                        className="text-sm mt-0.5 flex-shrink-0"
                        style={{ color: agent.color }}
                      >
                        ✓
                      </span>
                      <span
                        className="text-xs leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {cap}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* Sample output */}
                <div
                  className="rounded-xl p-3 mt-auto"
                  style={{
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  <div
                    className="font-mono text-xs mb-1"
                    style={{ color: "var(--text-muted)" }}
                  >
                    Ejemplo de output
                  </div>
                  <p
                    className="font-mono text-xs leading-relaxed italic"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {agent.sample}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Coming soon */}
        <div
          className="rounded-2xl p-6 flex flex-col sm:flex-row items-center gap-5 justify-between"
          style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid var(--border)",
          }}
        >
          <div>
            <div className="font-display font-semibold mb-1">
              Próximamente en el roadmap
            </div>
            <p
              className="text-sm"
              style={{ color: "var(--text-secondary)" }}
            >
              Como early adopter tenés influencia directa en qué se construye primero.
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {comingSoon.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium"
                  style={{
                    background: "rgba(255,255,255,0.03)",
                    border: "1px solid var(--border)",
                    color: item.color,
                  }}
                >
                  <Icon size={14} />
                  {item.label}
                  <span
                    className="text-xs px-1.5 py-0.5 rounded-full"
                    style={{
                      background: "rgba(255,255,255,0.07)",
                      color: "var(--text-muted)",
                      fontSize: "0.65rem",
                    }}
                  >
                    Soon
                  </span>
                </div>
              );
            })}
            <a
              href={CALENDLY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
              style={{ padding: "9px 18px", fontSize: "0.85rem" }}
            >
              Unirme al early access
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
