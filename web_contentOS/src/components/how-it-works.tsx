const steps = [
  {
    num: "01",
    title: "Conectamos tus cuentas",
    desc: "OAuth oficial de Instagram y TikTok. Sin contraseñas. En minutos.",
  },
  {
    num: "02",
    title: "Procesamos tu historial",
    desc: "Importamos todo tu contenido publicado y construimos el contexto de tu marca para la IA.",
  },
  {
    num: "03",
    title: "Operás con tu sistema",
    desc: "Dashboard, agentes de IA y calendario listos. Implementación en 3-7 días hábiles.",
  },
];

export default function HowItWorks() {
  return (
    <section className="section" id="how-it-works" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container">
        <div className="flex flex-col md:flex-row gap-16 items-start">
          {/* Left */}
          <div style={{ flex: "0 0 340px" }}>
            <p
              style={{
                fontSize: "0.75rem",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginBottom: "20px",
              }}
            >
              Proceso
            </p>
            <h2 className="heading-lg">
              De cero a sistema
              <br />en <span className="serif">3 pasos.</span>
            </h2>
          </div>

          {/* Right */}
          <div style={{ flex: 1 }}>
            {steps.map((step, i) => (
              <div
                key={step.num}
                style={{
                  display: "flex",
                  gap: "24px",
                  paddingBottom: i < steps.length - 1 ? "32px" : 0,
                  marginBottom: i < steps.length - 1 ? "32px" : 0,
                  borderBottom: i < steps.length - 1 ? "1px solid var(--border)" : "none",
                }}
              >
                <span
                  style={{
                    fontFamily: "IBM Plex Mono, monospace",
                    fontSize: "0.7rem",
                    color: "var(--text-muted)",
                    minWidth: "28px",
                    paddingTop: "4px",
                  }}
                >
                  {step.num}
                </span>
                <div>
                  <h3 style={{ fontSize: "1.1rem", fontWeight: 500, marginBottom: "8px", letterSpacing: "-0.01em" }}>
                    {step.title}
                  </h3>
                  <p style={{ fontSize: "0.9rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
