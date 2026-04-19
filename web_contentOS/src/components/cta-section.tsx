"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function CtaSection() {
  return (
    <section style={{ padding: "120px 0", borderTop: "1px solid var(--border)" }}>
      <div className="container-narrow text-center">
        {/* Gradient bar accent */}
        <div className="gradient-bar" style={{ width: "60px", margin: "0 auto 32px", borderRadius: "999px" }} />

        <motion.h2
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7, ease: [0.22,1,0.36,1] }}
          className="heading-lg"
          style={{ marginBottom: "20px" }}
        >
          ¿Listo para tener un sistema
          <br />operativo para tu{" "}
          <span className="serif">contenido?</span>
        </motion.h2>

        <motion.p
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.1, ease: [0.22,1,0.36,1] }}
          style={{
            color: "var(--text-secondary)",
            fontSize: "1rem",
            lineHeight: 1.7,
            marginBottom: "36px",
          }}
        >
          30 minutos. Sin costo. Sin compromiso.
          <br />Analizamos tu caso y te mostramos cómo funciona.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
            style={{ fontSize: "0.95rem", padding: "15px 36px" }}
          >
            Agendar llamada gratis
            <ArrowRight size={16} />
          </a>
        </motion.div>

        <p style={{ marginTop: "16px", fontSize: "0.72rem", color: "var(--text-muted)" }}>
          Respondemos en menos de 24hs · Implementación personalizada
        </p>
      </div>
    </section>
  );
}
