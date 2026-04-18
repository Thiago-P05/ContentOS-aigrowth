import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function EarlyAccess() {
  return (
    <section className="section" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container-narrow text-center">
        <div className="pill pill-accent inline-flex mb-8">
          <span className="dot" />
          Early Access — 2 marcas activas
        </div>

        <h2 className="heading-lg mb-6">
          Sé parte del
          <br /><span className="serif">primer círculo.</span>
        </h2>

        <p
          style={{
            color: "var(--text-secondary)",
            fontSize: "1rem",
            lineHeight: 1.7,
            maxWidth: "460px",
            margin: "0 auto 40px",
          }}
        >
          Estamos en las primeras implementaciones. Quienes se suman ahora
          acceden a precio especial e influyen directamente en el roadmap.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: "1px",
            background: "var(--border)",
            borderRadius: "12px",
            overflow: "hidden",
            marginBottom: "40px",
          }}
        >
          {[
            { val: "2", label: "Marcas activas" },
            { val: "Early", label: "Precio especial" },
            { val: "Directo", label: "Acceso al equipo" },
          ].map(s => (
            <div
              key={s.label}
              style={{
                background: "var(--bg-card)",
                padding: "24px 16px",
                textAlign: "center",
              }}
            >
              <div
                style={{
                  fontFamily: "IBM Plex Mono, monospace",
                  fontSize: "1.4rem",
                  fontWeight: 500,
                  color: "#c8f542",
                  marginBottom: "4px",
                }}
              >
                {s.val}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{s.label}</div>
            </div>
          ))}
        </div>

        <a
          href={CALENDLY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-white"
          style={{ fontSize: "0.9rem" }}
        >
          Quiero ser early adopter
          <ArrowRight size={15} />
        </a>
      </div>
    </section>
  );
}
