"use client";

import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const links = [
  { label: "Características", href: "#features" },
  { label: "Agentes IA", href: "#agents" },
  { label: "Para quién", href: "#for-who" },
  { label: "FAQ", href: "#faq" },
];

export default function Footer() {
  return (
    <footer style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container">
        {/* Main footer */}
        <div className="flex flex-col md:flex-row items-start justify-between gap-8 py-12">
          {/* Brand */}
          <div className="max-w-xs">
            <div className="flex items-center gap-2.5 mb-3">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ background: "var(--gradient-purple-cyan)" }}
              >
                <span className="font-display font-bold text-white text-sm">C</span>
              </div>
              <span
                className="font-display font-bold text-white"
                style={{ fontSize: "1rem", letterSpacing: "0.02em" }}
              >
                Content <span className="gradient-text">OS</span>
              </span>
            </div>
            <p
              className="text-sm leading-relaxed"
              style={{ color: "var(--text-muted)" }}
            >
              Sistema Operativo para la gestión estratégica de contenido en redes sociales.
            </p>
          </div>

          {/* Links */}
          <div className="flex flex-col gap-2">
            <span
              className="text-xs uppercase tracking-widest font-mono mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Navegación
            </span>
            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="text-sm no-underline transition-colors"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={(e) =>
                  (e.currentTarget.style.color = "var(--text)")
                }
                onMouseLeave={(e) =>
                  (e.currentTarget.style.color = "var(--text-secondary)")
                }
              >
                {l.label}
              </a>
            ))}
          </div>

          {/* CTA */}
          <div className="flex flex-col gap-3">
            <span
              className="text-xs uppercase tracking-widest font-mono mb-1"
              style={{ color: "var(--text-muted)" }}
            >
              Empezar
            </span>
            <a
              href={CALENDLY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
              style={{ padding: "10px 20px", fontSize: "0.85rem" }}
            >
              Agendar llamada
              <ArrowRight size={14} />
            </a>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              30 min · Sin compromiso
            </p>
          </div>
        </div>

        {/* Bottom bar */}
        <div
          className="flex flex-col sm:flex-row items-center justify-between gap-3 py-5"
          style={{ borderTop: "1px solid var(--border)" }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            © 2026 Content OS · Todos los derechos reservados
          </p>
          <p className="text-xs italic" style={{ color: "var(--text-muted)" }}>
            Hecho con IA. Implementado con propósito.
          </p>
        </div>
      </div>
    </footer>
  );
}
