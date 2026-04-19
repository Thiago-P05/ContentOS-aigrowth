"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Menu, X } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const links = [
  ["Producto",    "#features"],
  ["Agentes IA",  "#agents"],
  ["Para quién",  "#for-who"],
  ["FAQ",         "#faq"],
] as const;

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  return (
    <header className="fixed top-0 left-0 right-0 z-50 flex justify-center" style={{ padding: "18px 24px" }}>
      <motion.nav
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22,1,0.36,1] }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          background: scrolled ? "rgba(6,6,8,0.9)" : "rgba(255,255,255,0.05)",
          backdropFilter: "blur(20px)",
          border: "1px solid var(--border-mid)",
          borderRadius: "999px",
          padding: "6px 6px 6px 22px",
          transition: "background 0.3s",
          boxShadow: scrolled ? "0 4px 32px rgba(0,0,0,0.4)" : "none",
        }}
      >
        {/* Logo */}
        <a href="#" style={{ textDecoration: "none", marginRight: "12px" }}>
          <span
            className="font-display"
            style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text)", letterSpacing: "-0.01em" }}
          >
            Content <span className="serif" style={{ fontWeight: 700 }}>OS</span>
          </span>
        </a>

        {/* Links */}
        {links.map(([label, href]) => (
          <a
            key={href}
            href={href}
            className="hidden md:block"
            style={{
              padding: "8px 16px",
              fontSize: "0.82rem",
              fontWeight: 500,
              color: "var(--text-secondary)",
              textDecoration: "none",
              borderRadius: "999px",
              transition: "color 0.15s, background 0.15s",
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLElement).style.color = "var(--text)";
              (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.05)";
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLElement).style.color = "var(--text-secondary)";
              (e.currentTarget as HTMLElement).style.background = "transparent";
            }}
          >
            {label}
          </a>
        ))}

        {/* CTA */}
        <a
          href={CALENDLY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary hidden md:inline-flex"
          style={{ padding: "9px 20px", fontSize: "0.8rem" }}
        >
          Agendar llamada
        </a>

        {/* Mobile toggle */}
        <button
          className="md:hidden"
          style={{
            padding: "9px 14px",
            borderRadius: "999px",
            background: "rgba(255,255,255,0.06)",
            border: "1px solid var(--border-mid)",
            color: "var(--text-secondary)",
            cursor: "pointer",
          }}
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={16} /> : <Menu size={16} />}
        </button>
      </motion.nav>

      {/* Mobile menu */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            style={{
              position: "absolute",
              top: "72px",
              left: "16px",
              right: "16px",
              background: "rgba(6,6,8,0.97)",
              backdropFilter: "blur(20px)",
              border: "1px solid var(--border-mid)",
              borderRadius: "16px",
              padding: "12px",
              zIndex: 50,
            }}
          >
            {links.map(([label, href]) => (
              <a
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                style={{
                  display: "block",
                  padding: "12px 16px",
                  fontSize: "0.9rem",
                  color: "var(--text-secondary)",
                  textDecoration: "none",
                  borderRadius: "10px",
                }}
              >
                {label}
              </a>
            ))}
            <div style={{ padding: "8px 4px 4px" }}>
              <a
                href={CALENDLY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{ width: "100%", justifyContent: "center" }}
              >
                Agendar llamada
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
