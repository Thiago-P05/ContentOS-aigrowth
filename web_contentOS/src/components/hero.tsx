import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function Hero() {
  return (
    <section
      className="hero-bg relative min-h-screen flex flex-col items-center justify-center text-center overflow-hidden"
      style={{ paddingTop: "80px" }}
    >
      {/* Stars/particles effect */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(1px 1px at 20% 30%, rgba(255,255,255,0.15) 0%, transparent 100%), radial-gradient(1px 1px at 70% 20%, rgba(255,255,255,0.1) 0%, transparent 100%), radial-gradient(1px 1px at 45% 60%, rgba(255,255,255,0.08) 0%, transparent 100%), radial-gradient(1px 1px at 85% 50%, rgba(255,255,255,0.12) 0%, transparent 100%)",
        }}
      />

      {/* Bottom fade to black */}
      <div
        className="absolute bottom-0 left-0 right-0 pointer-events-none"
        style={{
          height: "40%",
          background: "linear-gradient(to bottom, transparent, #080808)",
        }}
      />

      <div className="container-narrow relative z-10">
        {/* Badge */}
        <div className="flex justify-center mb-8 fade-up">
          <div className="pill pill-accent">
            <span className="dot" />
            Early Access — Implementación personalizada
          </div>
        </div>

        {/* Headline */}
        <h1 className="heading-xl mb-6 fade-up delay-1">
          <span className="serif">Controlá</span> todo tu
          <br />
          contenido.
        </h1>

        {/* Sub */}
        <p
          className="mb-10 fade-up delay-2"
          style={{
            color: "rgba(255,255,255,0.55)",
            fontSize: "1.05rem",
            lineHeight: 1.7,
            maxWidth: "480px",
            margin: "0 auto 2.5rem",
          }}
        >
          Instagram, TikTok y agentes de IA especializados —
          todo en un sistema operativo diseñado para tu marca.
        </p>

        {/* CTA */}
        <div className="flex justify-center gap-3 fade-up delay-3">
          <a
            href={CALENDLY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-white"
          >
            Agendar llamada gratis
            <ArrowRight size={15} />
          </a>
          <a href="#features" className="btn btn-outline">
            Ver el sistema
          </a>
        </div>

        {/* Platforms */}
        <div
          className="flex items-center justify-center gap-6 mt-12 fade-up"
          style={{ color: "rgba(255,255,255,0.3)", fontSize: "0.75rem", letterSpacing: "0.06em", animationDelay: "0.5s", opacity: 0 }}
        >
          <span>INSTAGRAM</span>
          <span style={{ width: "3px", height: "3px", borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
          <span>TIKTOK</span>
          <span style={{ width: "3px", height: "3px", borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
          <span>AGENTES IA</span>
        </div>
      </div>
    </section>
  );
}
