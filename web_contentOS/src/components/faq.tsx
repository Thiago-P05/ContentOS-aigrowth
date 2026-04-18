"use client";

import { useState } from "react";
import { Plus, Minus } from "lucide-react";

const faqs = [
  {
    q: "¿Qué es Content OS exactamente?",
    a: "Un sistema operativo para tu contenido de redes sociales. Analytics de Instagram y TikTok, agentes de IA especializados y calendario editorial — todo en un dashboard implementado a medida para tu marca.",
  },
  {
    q: "¿En qué se diferencia de Metricool, Later o Buffer?",
    a: "Esas herramientas son genéricas y self-service. Content OS es un sistema implementado y configurado para vos, con IA entrenada en el contexto de tu marca y métricas derivadas que van mucho más allá de lo estándar.",
  },
  {
    q: "¿Con qué plataformas funciona?",
    a: "Instagram Business y TikTok. Más plataformas en el roadmap según demanda de los early adopters.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "El precio es personalizado. No hay planes fijos porque cada implementación es diferente. Lo hablamos en la llamada de diagnóstico, que es gratuita.",
  },
  {
    q: "¿Cuánto tarda la implementación?",
    a: "Entre 3 y 7 días hábiles. Incluye conexión de cuentas, procesamiento del historial, configuración de agentes con el brief de tu marca y onboarding.",
  },
  {
    q: "¿Necesito un equipo técnico?",
    a: "No. El dashboard es completamente no-técnico. Nosotros nos encargamos de todo el setup y mantenimiento.",
  },
];

export default function Faq() {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section className="section" id="faq" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container">
        <div className="flex flex-col md:flex-row gap-16">
          {/* Left */}
          <div style={{ flex: "0 0 280px" }}>
            <p
              style={{
                fontSize: "0.75rem",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--text-muted)",
                marginBottom: "16px",
              }}
            >
              FAQ
            </p>
            <h2
              style={{
                fontSize: "1.8rem",
                fontWeight: 400,
                letterSpacing: "-0.02em",
                lineHeight: 1.1,
              }}
            >
              Preguntas
              <br />
              <span className="serif">frecuentes.</span>
            </h2>
          </div>

          {/* Right */}
          <div style={{ flex: 1 }}>
            {faqs.map((faq, i) => (
              <div
                key={i}
                style={{ borderBottom: "1px solid var(--border)" }}
              >
                <button
                  onClick={() => setOpen(open === i ? null : i)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "16px",
                    padding: "20px 0",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    color: open === i ? "var(--text)" : "var(--text-secondary)",
                    transition: "color 0.15s",
                  }}
                >
                  <span style={{ fontSize: "0.95rem", fontWeight: 400, lineHeight: 1.4 }}>
                    {faq.q}
                  </span>
                  {open === i
                    ? <Minus size={14} style={{ flexShrink: 0, color: "var(--text-muted)" }} />
                    : <Plus size={14} style={{ flexShrink: 0, color: "var(--text-muted)" }} />
                  }
                </button>
                {open === i && (
                  <p
                    style={{
                      fontSize: "0.875rem",
                      color: "var(--text-secondary)",
                      lineHeight: 1.7,
                      paddingBottom: "20px",
                    }}
                  >
                    {faq.a}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
