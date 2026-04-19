"use client";

import { useState, useEffect } from "react";
import { Menu, X } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const links = [
  { label: "Características", href: "#features" },
  { label: "Agentes IA", href: "#agents" },
  { label: "Para quién", href: "#for-who" },
  { label: "FAQ", href: "#faq" },
];

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", handler, { passive: true });
    return () => window.removeEventListener("scroll", handler);
  }, []);

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
      style={{
        background: scrolled
          ? "rgba(8,8,12,0.85)"
          : "transparent",
        backdropFilter: scrolled ? "blur(16px)" : "none",
        borderBottom: scrolled
          ? "1px solid rgba(255,255,255,0.07)"
          : "1px solid transparent",
      }}
    >
      <div className="container">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <a href="#" className="flex items-center gap-2.5 no-underline">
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
          </a>

          {/* Desktop links */}
          <nav className="hidden md:flex items-center gap-6">
            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className="text-sm transition-colors duration-150 no-underline"
                style={{ color: "var(--text-secondary)", fontWeight: 500 }}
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
          </nav>

          {/* CTA */}
          <div className="hidden md:flex items-center gap-3">
            <a href={CALENDLY_URL} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ padding: "9px 20px", fontSize: "0.85rem" }}>
              Agendar llamada
            </a>
          </div>

          {/* Mobile toggle */}
          <button
            className="md:hidden p-2 rounded-lg transition-colors"
            style={{ color: "var(--text-secondary)" }}
            onClick={() => setOpen(!open)}
            aria-label="Toggle menu"
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {open && (
        <div
          className="md:hidden"
          style={{
            background: "rgba(8,8,12,0.97)",
            borderTop: "1px solid var(--border)",
          }}
        >
          <div className="container py-4 flex flex-col gap-1">
            {links.map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="block py-2.5 text-sm no-underline transition-colors"
                style={{ color: "var(--text-secondary)", fontWeight: 500 }}
              >
                {l.label}
              </a>
            ))}
            <div className="pt-3 border-t mt-2" style={{ borderColor: "var(--border)" }}>
              <a
                href={CALENDLY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary w-full justify-center"
                style={{ fontSize: "0.85rem" }}
              >
                Agendar llamada
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
