import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const agents = [
  {
    id: "01",
    name: "Brainstormer",
    role: "Ideación",
    description: "Genera ideas basadas en tu historial de métricas. Sabe qué hooks y formatos funcionan en tu cuenta.",
    sample: [
      { role: "user", text: "Necesito ideas para esta semana" },
      { role: "ai", text: "Tus tutoriales tienen +89% más views. Te propongo 5 variaciones para esta semana basadas en tu mejor contenido..." },
    ],
  },
  {
    id: "02",
    name: "Guionizador",
    role: "Guiones",
    description: "Escribe guiones completos para Reels y TikToks. Hook en 3 segundos, desarrollo y CTA incluidos.",
    sample: [
      { role: "user", text: "Guión de 60s sobre productividad" },
      { role: "ai", text: "[0-3s] 'La mayoría falla en esto...' [3-50s] Desarrollo con 3 puntos clave [50-60s] CTA: 'Guardalo para cuando lo necesitás'" },
    ],
  },
  {
    id: "03",
    name: "Carruseles",
    role: "Estructura",
    description: "Estructura tus carruseles slide a slide. Hook, desarrollo, recapitulación y CTA optimizados para saves.",
    sample: [
      { role: "user", text: "Carrusel sobre mi servicio" },
      { role: "ai", text: "Slide 1 (hook), 2-6 (valor concreto), 7 (síntesis), 8 (CTA con fricción baja). Apertura sugerida: '..." },
    ],
  },
];

export default function Agents() {
  return (
    <section className="section" id="agents">
      <div className="container">
        {/* Header */}
        <div className="mb-16">
          <p
            style={{
              fontSize: "0.75rem",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--text-muted)",
              marginBottom: "20px",
            }}
          >
            Agentes de IA
          </p>
          <h2 className="heading-lg" style={{ maxWidth: "600px" }}>
            Tu equipo <span className="serif">creativo</span>
            <br />siempre disponible.
          </h2>
        </div>

        {/* Agents */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
          {agents.map((agent) => (
            <div key={agent.id} className="card flex flex-col">
              {/* Chat preview */}
              <div style={{ padding: "20px", borderBottom: "1px solid var(--border)", flex: 1 }}>
                {agent.sample.map((msg, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      justifyContent: msg.role === "user" ? "flex-end" : "flex-start",
                      marginBottom: i < agent.sample.length - 1 ? "8px" : 0,
                    }}
                  >
                    <div
                      style={{
                        maxWidth: "85%",
                        padding: "8px 12px",
                        borderRadius: msg.role === "user" ? "12px 12px 2px 12px" : "12px 12px 12px 2px",
                        background: msg.role === "user" ? "rgba(255,255,255,0.07)" : "rgba(200,245,66,0.08)",
                        border: `1px solid ${msg.role === "user" ? "var(--border)" : "rgba(200,245,66,0.15)"}`,
                        fontSize: "0.75rem",
                        lineHeight: 1.5,
                        color: msg.role === "user" ? "var(--text-secondary)" : "rgba(200,245,66,0.9)",
                      }}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))}
              </div>

              {/* Info */}
              <div style={{ padding: "20px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: "8px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span
                      style={{
                        fontFamily: "IBM Plex Mono, monospace",
                        fontSize: "0.65rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      {agent.id}
                    </span>
                    <span style={{ fontSize: "0.95rem", fontWeight: 500 }}>{agent.name}</span>
                  </div>
                  <span
                    style={{
                      fontSize: "0.65rem",
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(200,245,66,0.08)",
                      border: "1px solid rgba(200,245,66,0.15)",
                      color: "#c8f542",
                    }}
                  >
                    {agent.role}
                  </span>
                </div>
                <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {agent.description}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Coming soon strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 20px",
            borderRadius: "12px",
            border: "1px solid var(--border)",
            background: "rgba(255,255,255,0.02)",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Próximamente →</span>
            {["Captions para clips", "Clonación de avatar IA"].map(f => (
              <span
                key={f}
                style={{
                  fontSize: "0.75rem",
                  padding: "3px 10px",
                  borderRadius: "999px",
                  border: "1px solid var(--border)",
                  color: "var(--text-secondary)",
                }}
              >
                {f}
              </span>
            ))}
          </div>
          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline"
            style={{ padding: "8px 16px", fontSize: "0.78rem" }}
          >
            Ser early adopter <ArrowRight size={13} />
          </a>
        </div>
      </div>
    </section>
  );
}
