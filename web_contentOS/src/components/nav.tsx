"use client";

import { useState, useEffect } from "react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 flex justify-center"
      style={{ padding: "20px 24px" }}
    >
      <nav
        className="flex items-center gap-1 transition-all duration-300"
        style={{
          background: scrolled ? "rgba(8,8,8,0.85)" : "rgba(255,255,255,0.06)",
          backdropFilter: "blur(16px)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: "999px",
          padding: "6px 6px 6px 20px",
        }}
      >
        {/* Logo */}
        <span
          className="text-sm font-medium mr-4"
          style={{ color: "var(--text)", letterSpacing: "0.02em" }}
        >
          Content <span className="serif" style={{ fontSize: "1.1em" }}>OS</span>
        </span>

        {/* Links */}
        {[
          ["Producto", "#features"],
          ["Agentes IA", "#agents"],
          ["Para quién", "#for-who"],
        ].map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="hidden md:block px-4 py-2 text-sm rounded-full transition-colors"
            style={{ color: "var(--text-secondary)", textDecoration: "none" }}
            onMouseEnter={e => (e.currentTarget.style.color = "var(--text)")}
            onMouseLeave={e => (e.currentTarget.style.color = "var(--text-secondary)")}
          >
            {label}
          </a>
        ))}

        {/* CTA */}
        <a
          href={CALENDLY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-white ml-2"
          style={{ padding: "9px 20px", fontSize: "0.8rem" }}
        >
          Agendar llamada
        </a>
      </nav>
    </header>
  );
}
