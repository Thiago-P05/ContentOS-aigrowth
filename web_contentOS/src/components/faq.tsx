"use client";

import { useState } from "react";
import { Plus, Minus } from "lucide-react";

const faqs = [
  {
    q: "¿Qué es Content OS exactamente?",
    a: "Content OS es un sistema operativo para la gestión de contenido de redes sociales. Centraliza analytics de Instagram y TikTok, agentes de IA especializados en creación de contenido y un calendario editorial en un solo dashboard. Lo implementamos de manera personalizada para cada marca o agencia.",
  },
  {
    q: "¿No es lo mismo que Buffer, Later o Metricool?",
    a: "No. Esas herramientas son genéricas y cubren necesidades básicas. Content OS es un sistema a medida, con IA entrenada en el contexto de tu marca, métricas derivadas que van más allá de lo estándar y agentes especializados para la creación. No es self-service: lo implementamos y configuramos nosotros.",
  },
  {
    q: "¿Con qué plataformas funciona?",
    a: "Actualmente soporta Instagram Business y TikTok. Próximamente se añadirán más plataformas según la demanda de los early adopters. YouTube está en el radar.",
  },
  {
    q: "¿Cómo es el proceso de implementación?",
    a: "Agendás una llamada, analizamos tu caso y diseñamos la implementación. Una vez confirmado, el proceso tarda 3-7 días hábiles e incluye: conexión de cuentas, procesamiento del histórico, configuración de agentes IA con el brief de tu marca y onboarding completo.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "El precio es personalizado según el perfil (agencia, marca, creador o freelancer) y las necesidades específicas. No hay planes fijos publicados porque cada implementación es única. Lo hablamos en la llamada de diagnóstico, que es gratuita.",
  },
  {
    q: "¿Qué pasa con la seguridad de mis datos?",
    a: "La conexión se hace mediante OAuth oficial de Instagram y TikTok — nunca manejamos contraseñas. Los datos se almacenan en una base de datos privada (Supabase con pgvector) asociada a tu implementación. No compartimos datos con terceros.",
  },
  {
    q: "¿Necesito un equipo técnico para usarlo?",
    a: "No. El sistema es completamente no-técnico para el usuario final. El dashboard es intuitivo y los agentes de IA funcionan en lenguaje natural. Nosotros nos encargamos de toda la parte técnica de la implementación y el mantenimiento.",
  },
  {
    q: "¿Qué son exactamente los Agentes de IA?",
    a: "Son asistentes especializados integrados en el dashboard que tienen acceso al contexto de tu marca y tus métricas. El Brainstormer genera ideas basadas en tu historial, el Diseñador de Carruseles estructura el contenido visual y el Guionizador escribe guiones de Reels y TikToks. Cada uno puede ser customizado con el tono y estilo de tu marca.",
  },
];

function FaqItem({
  q,
  a,
  isOpen,
  onToggle,
}: {
  q: string;
  a: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className="rounded-xl overflow-hidden transition-colors"
      style={{
        background: isOpen ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.02)",
        border: `1px solid ${isOpen ? "rgba(108,71,255,0.25)" : "var(--border)"}`,
      }}
    >
      <button
        className="w-full flex items-center justify-between gap-4 p-5 text-left"
        onClick={onToggle}
      >
        <span
          className="font-display font-semibold text-sm leading-snug"
          style={{ color: isOpen ? "white" : "var(--text-secondary)" }}
        >
          {q}
        </span>
        <div
          className="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center"
          style={{
            background: isOpen ? "rgba(108,71,255,0.2)" : "rgba(255,255,255,0.05)",
            border: `1px solid ${isOpen ? "rgba(108,71,255,0.4)" : "var(--border)"}`,
          }}
        >
          {isOpen ? (
            <Minus size={12} style={{ color: "#a78bfa" }} />
          ) : (
            <Plus size={12} style={{ color: "var(--text-muted)" }} />
          )}
        </div>
      </button>
      {isOpen && (
        <div className="px-5 pb-5">
          <p
            className="text-sm leading-relaxed"
            style={{ color: "var(--text-secondary)" }}
          >
            {a}
          </p>
        </div>
      )}
    </div>
  );
}

export default function Faq() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="section" id="faq">
      <div className="container">
        <div className="max-w-2xl mx-auto">
          {/* Header */}
          <div className="text-center mb-10">
            <div className="pill pill-purple inline-flex mb-4">
              <span>FAQ</span>
            </div>
            <h2
              className="font-display font-bold mb-3"
              style={{ fontSize: "clamp(1.6rem, 3.5vw, 2.25rem)", letterSpacing: "-0.02em" }}
            >
              Preguntas frecuentes
            </h2>
            <p style={{ color: "var(--text-secondary)", fontSize: "0.95rem" }}>
              Si no encontrás tu respuesta acá, te la damos en la llamada.
            </p>
          </div>

          {/* FAQ list */}
          <div className="space-y-2.5">
            {faqs.map((faq, i) => (
              <FaqItem
                key={i}
                q={faq.q}
                a={faq.a}
                isOpen={openIndex === i}
                onToggle={() => setOpenIndex(openIndex === i ? null : i)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
