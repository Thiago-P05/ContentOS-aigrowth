import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function Footer() {
  return (
    <footer style={{ borderTop: "1px solid var(--border)" }}>
      {/* Gradient bar */}
      <div className="gradient-bar" />

      <div className="container">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "32px 0",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <span className="font-display" style={{ fontSize: "0.95rem", fontWeight: 800, letterSpacing: "-0.01em" }}>
            Content <span className="serif">OS</span>
          </span>

          <div style={{ display: "flex", gap: "20px", alignItems: "center", flexWrap: "wrap" }}>
            {[["Producto","#features"],["Agentes IA","#agents"],["Para quién","#for-who"],["FAQ","#faq"]].map(([l,h]) => (
              <a key={h} href={h} style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>{l}</a>
            ))}
          </div>

          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
            style={{ padding: "9px 20px", fontSize: "0.8rem" }}
          >
            Agendar <ArrowRight size={13} />
          </a>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            padding: "16px 0",
            borderTop: "1px solid var(--border)",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>© 2026 Content OS</span>
          <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontStyle: "italic" }}>Hecho con IA. Implementado con propósito.</span>
        </div>
      </div>
    </footer>
  );
}
