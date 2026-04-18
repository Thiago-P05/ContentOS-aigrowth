const profiles = [
  {
    name: "Agencias",
    unlock: "Sistema unificado por cliente. Reportes con datos reales. Diferenciación real frente a la competencia.",
  },
  {
    name: "Marcas medianas",
    unlock: "Un sistema hecho para vos, no un SaaS genérico. IA entrenada en el tono y contexto de tu marca.",
  },
  {
    name: "Creadores",
    unlock: "De publicar por intuición a publicar con datos. Entendé exactamente qué retiene y qué pierde audiencia.",
  },
  {
    name: "Freelancers",
    unlock: "Trabajá como una agencia completa. Propuestas y reportes respaldados por métricas reales.",
  },
];

export default function ForWho() {
  return (
    <section className="section" id="for-who" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container">
        <div className="text-center mb-16">
          <p
            style={{
              fontSize: "0.75rem",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--text-muted)",
              marginBottom: "20px",
            }}
          >
            Para quién
          </p>
          <h2 className="heading-lg">
            Para todo equipo que tome
            <br />el contenido <span className="serif">en serio.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => (
            <div
              key={p.name}
              className="card"
              style={{ padding: "32px" }}
            >
              <h3
                style={{
                  fontSize: "1.4rem",
                  fontWeight: 400,
                  letterSpacing: "-0.02em",
                  marginBottom: "12px",
                  color: "var(--text)",
                }}
              >
                {p.name}
              </h3>
              <p style={{ fontSize: "0.875rem", color: "var(--text-secondary)", lineHeight: 1.7 }}>
                {p.unlock}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
