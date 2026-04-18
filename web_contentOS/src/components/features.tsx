const features = [
  { label: "Analytics multi-plataforma", desc: "Instagram y TikTok unificados" },
  { label: "Biblioteca de contenido", desc: "Todo tu historial en un lugar" },
  { label: "Métricas de audiencia", desc: "Demografía y horarios reales" },
  { label: "Detección de patrones", desc: "Hooks y formatos ganadores" },
  { label: "Calendario editorial", desc: "Planificación basada en datos" },
  { label: "Análisis competitivo", desc: "Seguí a tu competencia" },
];

export default function Features() {
  return (
    <section style={{ padding: "0 0 120px" }}>
      <div className="container">
        <div className="divider mb-0">
          {features.map((f, i) => (
            <div
              key={f.label}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "20px 0",
                borderBottom: "1px solid var(--border)",
                gap: "16px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                <span
                  style={{
                    fontFamily: "IBM Plex Mono, monospace",
                    fontSize: "0.65rem",
                    color: "var(--text-muted)",
                    minWidth: "20px",
                  }}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span style={{ fontSize: "1rem", fontWeight: 400, color: "var(--text)" }}>
                  {f.label}
                </span>
              </div>
              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", textAlign: "right" }}>
                {f.desc}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
