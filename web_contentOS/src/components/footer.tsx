import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function Footer() {
  return (
    <footer style={{ borderTop: "1px solid var(--border)" }}>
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
          {/* Brand */}
          <span
            style={{
              fontSize: "0.9rem",
              fontWeight: 500,
              letterSpacing: "0.01em",
            }}
          >
            Content <span className="serif">OS</span>
          </span>

          {/* Links */}
          <div style={{ display: "flex", gap: "24px", alignItems: "center" }}>
            {[
              ["Producto", "#features"],
              ["Agentes IA", "#agents"],
              ["Para quién", "#for-who"],
              ["FAQ", "#faq"],
            ].map(([label, href]) => (
              <a
                key={href}
                href={href}
                style={{
                  fontSize: "0.8rem",
                  color: "var(--text-muted)",
                  textDecoration: "none",
                  transition: "color 0.15s",
                }}
              >
                {label}
              </a>
            ))}
          </div>

          {/* CTA */}
          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline"
            style={{ padding: "8px 16px", fontSize: "0.78rem" }}
          >
            Agendar llamada <ArrowRight size={13} />
          </a>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 0",
            borderTop: "1px solid var(--border)",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            © 2026 Content OS
          </span>
          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontStyle: "italic" }}>
            Hecho con IA. Implementado con propósito.
          </span>
        </div>
      </div>
    </footer>
  );
}
