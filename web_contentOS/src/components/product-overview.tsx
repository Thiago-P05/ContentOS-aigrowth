export default function ProductOverview() {
  return (
    <section className="section" id="features">
      <div className="container">
        {/* Heading */}
        <div className="text-center mb-20">
          <h2 className="heading-lg mb-6">
            <span className="serif">Analizá,</span> planificá
            <br />y creá. En un solo lugar.
          </h2>
          <p style={{ color: "var(--text-secondary)", maxWidth: "440px", margin: "0 auto", lineHeight: 1.7 }}>
            No es otra herramienta de analytics. Es el sistema operativo
            completo de tu contenido, implementado a medida.
          </p>
        </div>

        {/* Three pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              num: "01",
              title: "Analiza",
              desc: "Métricas reales de Instagram y TikTok centralizadas. Views, alcance, retención, audiencia — todo en un dashboard.",
              visual: (
                /* Mini metric display */
                <div style={{ padding: "20px" }}>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {[
                      { label: "Views", value: "+127%", color: "#4ade80" },
                      { label: "Alcance", value: "48.2K", color: "#60a5fa" },
                      { label: "Eng. Rate", value: "8.4%", color: "#c084fc" },
                    ].map(m => (
                      <div
                        key={m.label}
                        style={{
                          background: "rgba(255,255,255,0.04)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          padding: "10px 14px",
                          flex: 1,
                          minWidth: "80px",
                        }}
                      >
                        <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", marginBottom: "4px" }}>{m.label}</div>
                        <div style={{ fontSize: "1rem", fontFamily: "IBM Plex Mono, monospace", color: m.color, fontWeight: 500 }}>{m.value}</div>
                      </div>
                    ))}
                  </div>
                  {/* Fake sparkline */}
                  <div style={{ marginTop: "12px" }}>
                    <svg viewBox="0 0 240 40" style={{ width: "100%", height: "40px" }}>
                      <defs>
                        <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#4ade80" stopOpacity="0.3" />
                          <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M0,35 C30,30 50,20 80,18 C110,16 130,28 160,14 C185,4 210,8 240,2" fill="none" stroke="#4ade80" strokeWidth="1.5" />
                      <path d="M0,35 C30,30 50,20 80,18 C110,16 130,28 160,14 C185,4 210,8 240,2 L240,40 L0,40Z" fill="url(#g1)" />
                    </svg>
                  </div>
                </div>
              ),
            },
            {
              num: "02",
              title: "Planifica",
              desc: "Calendario editorial inteligente. Visualizá tu estrategia, identificá patrones y schedulá con contexto de datos.",
              visual: (
                <div style={{ padding: "20px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "4px" }}>
                    {["L","M","X","J","V","S","D"].map(d => (
                      <div key={d} style={{ textAlign: "center", fontSize: "0.6rem", color: "var(--text-muted)", paddingBottom: "4px" }}>{d}</div>
                    ))}
                    {Array.from({ length: 28 }, (_, i) => (
                      <div
                        key={i}
                        style={{
                          aspectRatio: "1",
                          borderRadius: "4px",
                          background: [3,7,10,14,17,21,24].includes(i) ? "rgba(200,245,66,0.15)" : "rgba(255,255,255,0.03)",
                          border: i === 14 ? "1px solid rgba(200,245,66,0.5)" : "1px solid transparent",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "0.6rem",
                          color: [3,7,10,14,17,21,24].includes(i) ? "#c8f542" : "var(--text-muted)",
                        }}
                      >
                        {i + 1}
                      </div>
                    ))}
                  </div>
                </div>
              ),
            },
            {
              num: "03",
              title: "Crea",
              desc: "Agentes de IA entrenados para tu marca. Generan ideas, estructuran carruseles y escriben guiones de Reels.",
              visual: (
                <div style={{ padding: "20px" }}>
                  {[
                    { name: "Brainstormer", status: "Activo" },
                    { name: "Guionizador", status: "Activo" },
                    { name: "Carruseles", status: "Activo" },
                  ].map((a, i) => (
                    <div
                      key={a.name}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        background: "rgba(255,255,255,0.03)",
                        border: "1px solid var(--border)",
                        marginBottom: i < 2 ? "6px" : 0,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#c8f542" }} />
                        <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>{a.name}</span>
                      </div>
                      <span style={{ fontSize: "0.65rem", color: "#c8f542", fontFamily: "IBM Plex Mono, monospace" }}>{a.status}</span>
                    </div>
                  ))}
                </div>
              ),
            },
          ].map(pillar => (
            <div key={pillar.num} className="card flex flex-col">
              {/* Visual area */}
              <div style={{ borderBottom: "1px solid var(--border)" }}>
                {pillar.visual}
              </div>
              {/* Text */}
              <div style={{ padding: "24px" }}>
                <div
                  style={{
                    fontFamily: "IBM Plex Mono, monospace",
                    fontSize: "0.65rem",
                    color: "var(--text-muted)",
                    letterSpacing: "0.08em",
                    marginBottom: "8px",
                  }}
                >
                  {pillar.num}
                </div>
                <h3
                  style={{
                    fontSize: "1.15rem",
                    fontWeight: 500,
                    marginBottom: "6px",
                    letterSpacing: "-0.01em",
                  }}
                >
                  {pillar.title}
                </h3>
                <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {pillar.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
