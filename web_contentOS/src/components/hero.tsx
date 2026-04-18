"use client";

import { ArrowRight, Play, TrendingUp, Users, BarChart2, Zap } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const floatingMetrics = [
  { label: "Views", value: "+127%", color: "#4ade80", icon: TrendingUp },
  { label: "Alcance", value: "48.2K", color: "#00d4ff", icon: Users },
  { label: "Engagement", value: "8.4%", color: "#a78bfa", icon: BarChart2 },
  { label: "IA activa", value: "3 agents", color: "#f472b6", icon: Zap },
];

const platforms = [
  {
    name: "Instagram",
    color: "#e1306c",
    bg: "rgba(225,48,108,0.1)",
    svg: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
      </svg>
    ),
  },
  {
    name: "TikTok",
    color: "#00f2ea",
    bg: "rgba(0,242,234,0.08)",
    svg: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
        <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.19 8.19 0 004.79 1.53V6.77a4.85 4.85 0 01-1.02-.08z" />
      </svg>
    ),
  },
];

export default function Hero() {
  return (
    <section
      className="relative min-h-screen flex flex-col justify-center overflow-hidden"
      style={{ paddingTop: "80px" }}
    >
      {/* Background glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: "var(--gradient-glow)" }}
      />
      {/* Grid background */}
      <div
        className="absolute inset-0 grid-bg opacity-40 pointer-events-none"
      />

      <div className="container relative z-10">
        <div className="flex flex-col lg:flex-row items-center gap-16 py-20">
          {/* Left: Copy */}
          <div className="flex-1 text-center lg:text-left max-w-2xl mx-auto lg:mx-0">
            {/* Badge */}
            <div className="inline-flex items-center gap-2 pill pill-purple mb-6">
              <span>✦</span>
              <span>Sistema Operativo para Contenido</span>
            </div>

            {/* Headline */}
            <h1
              className="font-display font-extrabold leading-tight mb-6"
              style={{ fontSize: "clamp(2.5rem, 5vw, 3.75rem)", letterSpacing: "-0.02em" }}
            >
              Gestioná todo tu{" "}
              <span className="gradient-text">contenido de redes</span>{" "}
              en un solo sistema
            </h1>

            {/* Subheadline */}
            <p
              className="text-lg leading-relaxed mb-8"
              style={{ color: "var(--text-secondary)", maxWidth: "520px" }}
            >
              Instagram, TikTok, IA y planificación editorial — todo conectado.
              Un sistema a medida para tu marca o agencia que analiza, organiza
              y crea con vos.
            </p>

            {/* Platform badges */}
            <div className="flex items-center gap-3 mb-8 justify-center lg:justify-start flex-wrap">
              {platforms.map((p) => (
                <div
                  key={p.name}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium"
                  style={{
                    background: p.bg,
                    border: `1px solid ${p.color}40`,
                    color: p.color,
                  }}
                >
                  {p.svg}
                  {p.name}
                </div>
              ))}
              <div
                className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium"
                style={{
                  background: "rgba(139,92,246,0.1)",
                  border: "1px solid rgba(139,92,246,0.3)",
                  color: "#a78bfa",
                }}
              >
                <Zap size={14} />
                Agentes IA
              </div>
            </div>

            {/* CTAs */}
            <div className="flex items-center gap-4 flex-wrap justify-center lg:justify-start">
              <a
                href={CALENDLY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
                style={{ fontSize: "0.95rem", padding: "13px 28px" }}
              >
                Agendar llamada gratis
                <ArrowRight size={16} />
              </a>
              <a
                href="#how-it-works"
                className="btn-secondary"
                style={{ fontSize: "0.95rem", padding: "13px 24px" }}
              >
                <Play size={14} />
                Ver cómo funciona
              </a>
            </div>

            <p className="mt-4 text-xs" style={{ color: "var(--text-muted)" }}>
              Sin costo. Sin compromiso. Implementación personalizada.
            </p>
          </div>

          {/* Right: Dashboard mock */}
          <div className="flex-1 relative w-full max-w-xl lg:max-w-none">
            {/* Floating metrics */}
            <div
              className="absolute -top-6 -left-4 z-20 hidden sm:block"
              style={{ animation: "fadeUp 0.8s ease 0.2s both" }}
            >
              <div
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl"
                style={{
                  background: "rgba(14,14,22,0.9)",
                  border: "1px solid rgba(74,222,128,0.25)",
                  backdropFilter: "blur(8px)",
                }}
              >
                <TrendingUp size={14} style={{ color: "#4ade80" }} />
                <span className="font-mono text-xs font-medium" style={{ color: "#4ade80" }}>
                  Views +127%
                </span>
              </div>
            </div>

            <div
              className="absolute -bottom-4 -right-2 z-20 hidden sm:block"
              style={{ animation: "fadeUp 0.8s ease 0.4s both" }}
            >
              <div
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl"
                style={{
                  background: "rgba(14,14,22,0.9)",
                  border: "1px solid rgba(139,92,246,0.25)",
                  backdropFilter: "blur(8px)",
                }}
              >
                <Zap size={14} style={{ color: "#a78bfa" }} />
                <span className="font-mono text-xs font-medium" style={{ color: "#a78bfa" }}>
                  Brainstormer activo
                </span>
              </div>
            </div>

            {/* Main dashboard card */}
            <div
              className="dashboard-mock relative"
              style={{
                boxShadow: "0 0 80px rgba(108,71,255,0.12), 0 0 160px rgba(0,212,255,0.05)",
              }}
            >
              {/* Window chrome */}
              <div
                className="flex items-center gap-1.5 px-4 py-3"
                style={{ borderBottom: "1px solid var(--border)" }}
              >
                <div className="w-3 h-3 rounded-full" style={{ background: "#ff5f57" }} />
                <div className="w-3 h-3 rounded-full" style={{ background: "#febc2e" }} />
                <div className="w-3 h-3 rounded-full" style={{ background: "#28c840" }} />
                <div
                  className="ml-3 font-mono text-xs px-3 py-0.5 rounded"
                  style={{
                    background: "rgba(255,255,255,0.05)",
                    color: "var(--text-muted)",
                  }}
                >
                  dashboard.contentos.app
                </div>
              </div>

              {/* Dashboard content */}
              <div className="p-5">
                {/* Top metrics row */}
                <div className="grid grid-cols-2 gap-2.5 mb-4">
                  {floatingMetrics.map((m) => (
                    <div key={m.label} className="metric-bubble">
                      <div
                        className="text-xs mb-1"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {m.label}
                      </div>
                      <div
                        className="font-mono font-semibold text-base"
                        style={{ color: m.color }}
                      >
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Fake chart area */}
                <div
                  className="rounded-xl p-4 mb-3"
                  style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border)" }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                      Rendimiento — últimos 30 días
                    </span>
                    <span className="pill pill-green" style={{ fontSize: "0.65rem", padding: "2px 8px" }}>
                      ↑ 34%
                    </span>
                  </div>
                  {/* SVG chart */}
                  <svg viewBox="0 0 300 60" className="w-full" style={{ height: "60px" }}>
                    <defs>
                      <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6c47ff" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#6c47ff" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M0,50 C20,45 40,30 70,28 C100,26 120,40 150,22 C180,8 200,18 230,12 C250,8 270,5 300,2"
                      fill="none"
                      stroke="url(#lineGrad)"
                      strokeWidth="2"
                      style={{ stroke: "#6c47ff" }}
                    />
                    <path
                      d="M0,50 C20,45 40,30 70,28 C100,26 120,40 150,22 C180,8 200,18 230,12 C250,8 270,5 300,2 L300,60 L0,60 Z"
                      fill="url(#chartGrad)"
                    />
                  </svg>
                </div>

                {/* Content list */}
                <div className="space-y-2">
                  {[
                    { title: "Tutorial de producto", views: "24.8K", trend: "+89%" },
                    { title: "Behind the scenes", views: "18.3K", trend: "+42%" },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="flex items-center justify-between px-3 py-2 rounded-lg"
                      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--border)" }}
                    >
                      <div
                        className="w-8 h-8 rounded-lg flex-shrink-0"
                        style={{ background: "rgba(108,71,255,0.2)" }}
                      />
                      <span
                        className="flex-1 ml-2.5 text-xs truncate"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {item.title}
                      </span>
                      <div className="flex items-center gap-2 ml-2">
                        <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>
                          {item.views}
                        </span>
                        <span
                          className="font-mono text-xs"
                          style={{ color: "#4ade80" }}
                        >
                          {item.trend}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
