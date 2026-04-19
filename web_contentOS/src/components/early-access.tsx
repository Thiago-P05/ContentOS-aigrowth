"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const AVATARS = [
  { bg: "#6c47ff", initials: "MR" },
  { bg: "#00d4ff", initials: "AL" },
  { bg: "#c8f542", initials: "JP", color: "#000" },
  { bg: "#f472b6", initials: "SK" },
];

export default function EarlyAccess() {
  return (
    <section className="section" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container-narrow text-center">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7, ease: [0.22,1,0.36,1] }}
        >
          <div className="pill pill-accent inline-flex mb-8">
            <span className="dot" />
            Early Access — 2 marcas activas
          </div>

          <h2 className="heading-lg mb-6">
            Sé parte del
            <br /><span className="serif">primer círculo.</span>
          </h2>

          <p style={{ color: "var(--text-secondary)", fontSize: "1rem", lineHeight: 1.7, maxWidth: "440px", margin: "0 auto 40px" }}>
            Estamos en las primeras implementaciones. Quienes se suman
            ahora acceden a precio especial e influyen en el roadmap.
          </p>

          {/* Stats grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: "1px",
              background: "var(--border)",
              borderRadius: "14px",
              overflow: "hidden",
              marginBottom: "40px",
            }}
          >
            {[
              { val: "2", label: "Marcas activas" },
              { val: "Early", label: "Precio especial" },
              { val: "Directo", label: "Acceso al equipo" },
            ].map(s => (
              <div key={s.label} style={{ background: "var(--bg-card)", padding: "24px 16px", textAlign: "center" }}>
                <div style={{ fontFamily: "IBM Plex Mono, monospace", fontSize: "1.5rem", fontWeight: 500, color: "var(--accent)", marginBottom: "4px" }}>
                  {s.val}
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Social proof + CTA */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div className="avatars">
                {AVATARS.map(a => (
                  <div key={a.initials} className="avatar" style={{ background: a.bg, color: a.color ?? "#fff" }}>
                    {a.initials}
                  </div>
                ))}
              </div>
              <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                Primeras marcas ya operando con el sistema
              </span>
            </div>

            <a
              href={CALENDLY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              style={{ fontSize: "0.9rem" }}
            >
              Quiero ser early adopter
              <ArrowRight size={15} />
            </a>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
