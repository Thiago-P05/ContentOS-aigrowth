"use client";

import { ArrowRight, Calendar } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function CtaSection() {
  return (
    <section className="section-sm">
      <div className="container">
        <div
          className="rounded-3xl p-10 lg:p-16 text-center relative overflow-hidden"
          style={{
            background: "var(--gradient-brand)",
          }}
        >
          {/* Overlay noise */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(ellipse 60% 80% at 50% 50%, rgba(0,0,0,0.3), rgba(0,0,0,0.55))",
            }}
          />

          {/* Background circles */}
          <div
            className="absolute -top-20 -left-20 w-80 h-80 rounded-full pointer-events-none opacity-20"
            style={{ background: "rgba(255,255,255,0.15)", filter: "blur(60px)" }}
          />
          <div
            className="absolute -bottom-20 -right-20 w-80 h-80 rounded-full pointer-events-none opacity-20"
            style={{ background: "rgba(255,255,255,0.1)", filter: "blur(80px)" }}
          />

          <div className="relative z-10 max-w-2xl mx-auto">
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium mb-6"
              style={{
                background: "rgba(255,255,255,0.15)",
                border: "1px solid rgba(255,255,255,0.25)",
                backdropFilter: "blur(8px)",
              }}
            >
              <Calendar size={14} />
              Llamada de 30 min · Sin compromiso
            </div>

            <h2
              className="font-display font-extrabold text-white mb-4"
              style={{ fontSize: "clamp(2rem, 5vw, 3.25rem)", letterSpacing: "-0.02em" }}
            >
              ¿Listo para tener un sistema operativo para tu contenido?
            </h2>
            <p
              className="text-lg mb-8 leading-relaxed"
              style={{ color: "rgba(255,255,255,0.75)" }}
            >
              Agendá una llamada gratuita de 30 minutos. Analizamos tu situación
              actual y te mostramos cómo funcionaría Content OS para tu marca o agencia.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <a
                href={CALENDLY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 font-display font-bold text-base rounded-xl"
                style={{
                  background: "white",
                  color: "#08080c",
                  padding: "14px 32px",
                  transition: "transform 0.15s, box-shadow 0.2s",
                  boxShadow: "0 4px 30px rgba(0,0,0,0.3)",
                  textDecoration: "none",
                  letterSpacing: "0.01em",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.transform = "translateY(-2px)";
                  (e.currentTarget as HTMLElement).style.boxShadow = "0 8px 40px rgba(0,0,0,0.4)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.transform = "translateY(0)";
                  (e.currentTarget as HTMLElement).style.boxShadow = "0 4px 30px rgba(0,0,0,0.3)";
                }}
              >
                Agendar llamada gratis
                <ArrowRight size={18} />
              </a>
            </div>

            <p
              className="mt-5 text-sm"
              style={{ color: "rgba(255,255,255,0.5)" }}
            >
              Respondemos en menos de 24hs · Implementación personalizada · Sin costo inicial
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
