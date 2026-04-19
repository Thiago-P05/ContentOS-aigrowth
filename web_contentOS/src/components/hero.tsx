"use client";

import { motion } from "framer-motion";
import { ArrowRight, Star } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

const AVATARS = [
  { bg: "#6c47ff", initials: "MR" },
  { bg: "#00d4ff", initials: "AL" },
  { bg: "#c8f542", initials: "JP", color: "#000" },
  { bg: "#f472b6", initials: "SK" },
  { bg: "#fb923c", initials: "VC" },
];

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.1 } },
};

const fadeUp = {
  hidden: { opacity: 0, y: 28 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] } },
};

export default function Hero() {
  return (
    <section className="hero-bg relative min-h-screen flex flex-col overflow-hidden">
      {/* ── Animated gradient bar ── */}
      <div className="gradient-bar w-full" />

      {/* ── Grid overlay ── */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)",
          backgroundSize: "80px 80px",
          maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 0%, transparent 70%)",
        }}
      />

      {/* ── Radial glow center ── */}
      <div
        className="absolute pointer-events-none"
        style={{
          top: "10%",
          left: "50%",
          transform: "translateX(-50%)",
          width: "600px",
          height: "400px",
          background: "radial-gradient(ellipse, rgba(108,71,255,0.15) 0%, rgba(0,212,255,0.06) 40%, transparent 70%)",
          filter: "blur(40px)",
        }}
      />

      {/* ── Bottom fade ── */}
      <div
        className="absolute bottom-0 left-0 right-0 pointer-events-none"
        style={{ height: "35%", background: "linear-gradient(to bottom, transparent, #060608)" }}
      />

      {/* ── Content ── */}
      <div
        className="container-narrow relative z-10 flex flex-col items-center text-center"
        style={{ paddingTop: "140px", paddingBottom: "100px" }}
      >
        <motion.div
          variants={stagger}
          initial="hidden"
          animate="show"
          className="flex flex-col items-center gap-6"
        >
          {/* Badge */}
          <motion.div variants={fadeUp}>
            <div className="pill pill-accent">
              <span className="dot" />
              Early Access — Implementación personalizada
            </div>
          </motion.div>

          {/* Headline */}
          <motion.h1 variants={fadeUp} className="heading-xl">
            <span className="serif">Controlá</span> todo tu
            <br />
            contenido.
          </motion.h1>

          {/* Sub */}
          <motion.p
            variants={fadeUp}
            style={{
              color: "var(--text-secondary)",
              fontSize: "1.05rem",
              lineHeight: 1.7,
              maxWidth: "480px",
            }}
          >
            Instagram, TikTok y agentes de IA — un sistema operativo
            a medida para tu marca que analiza, planifica y crea.
          </motion.p>

          {/* CTA buttons */}
          <motion.div variants={fadeUp} className="flex items-center gap-3 flex-wrap justify-center">
            <a
              href={CALENDLY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              style={{ padding: "14px 28px", fontSize: "0.9rem" }}
            >
              Agendar llamada gratis
              <ArrowRight size={16} />
            </a>
            <a href="#features" className="btn btn-ghost">
              Ver el sistema
            </a>
          </motion.div>

          {/* Social proof */}
          <motion.div
            variants={fadeUp}
            className="flex items-center gap-3 flex-wrap justify-center"
            style={{ marginTop: "8px" }}
          >
            {/* Overlapping avatars */}
            <div className="avatars">
              {AVATARS.map((a) => (
                <div
                  key={a.initials}
                  className="avatar"
                  style={{ background: a.bg, color: a.color ?? "#fff" }}
                >
                  {a.initials}
                </div>
              ))}
            </div>

            {/* Stars + text */}
            <div style={{ display: "flex", flexDirection: "column", gap: "2px", textAlign: "left" }}>
              <div style={{ display: "flex", gap: "2px" }}>
                {[...Array(5)].map((_, i) => (
                  <Star key={i} size={11} fill="#c8f542" style={{ color: "#c8f542" }} />
                ))}
              </div>
              <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                Primeras marcas ya operando con el sistema
              </span>
            </div>
          </motion.div>

          {/* Platform tags */}
          <motion.div
            variants={fadeUp}
            className="flex items-center gap-2 flex-wrap justify-center"
            style={{ marginTop: "12px" }}
          >
            {["Instagram", "TikTok", "Agentes IA", "Calendario editorial"].map((tag) => (
              <span
                key={tag}
                style={{
                  fontSize: "0.7rem",
                  padding: "4px 12px",
                  borderRadius: "999px",
                  border: "1px solid var(--border-mid)",
                  color: "var(--text-muted)",
                  letterSpacing: "0.04em",
                }}
              >
                {tag}
              </span>
            ))}
          </motion.div>
        </motion.div>
      </div>

      {/* ── Dashboard preview strip ── */}
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.8, duration: 1, ease: [0.22, 1, 0.36, 1] }}
        className="container relative z-10"
        style={{ paddingBottom: "60px" }}
      >
        <div
          className="screen-wrap"
          style={{
            maxWidth: "860px",
            margin: "0 auto",
            boxShadow: "0 0 0 1px rgba(108,71,255,0.15), 0 32px 80px rgba(0,0,0,0.6), 0 0 80px rgba(108,71,255,0.08)",
          }}
        >
          {/* Window bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "12px 16px",
              borderBottom: "1px solid var(--border)",
              background: "rgba(255,255,255,0.02)",
            }}
          >
            {["#ff5f57","#febc2e","#28c840"].map(c => (
              <div key={c} style={{ width: "10px", height: "10px", borderRadius: "50%", background: c }} />
            ))}
            <div
              style={{
                marginLeft: "12px",
                padding: "2px 14px",
                borderRadius: "4px",
                background: "rgba(255,255,255,0.04)",
                color: "var(--text-muted)",
                fontSize: "0.7rem",
                fontFamily: "IBM Plex Mono, monospace",
              }}
            >
              contentos.app/dashboard
            </div>
          </div>

          {/* Dashboard interior */}
          <div style={{ padding: "20px", display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: "12px" }}>
            {[
              { label: "Views totales", value: "248.4K", delta: "+127%", color: "#4ade80" },
              { label: "Alcance", value: "89.2K", delta: "+44%", color: "#00d4ff" },
              { label: "Engagement", value: "8.4%", delta: "+2.1%", color: "#a78bfa" },
              { label: "Nuevos seguidores", value: "1,840", delta: "+89%", color: "#c8f542" },
            ].map(m => (
              <div
                key={m.label}
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  padding: "14px",
                }}
              >
                <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", marginBottom: "6px" }}>{m.label}</div>
                <div style={{ fontSize: "1.2rem", fontFamily: "IBM Plex Mono, monospace", fontWeight: 500, color: m.color, marginBottom: "4px" }}>{m.value}</div>
                <div style={{ fontSize: "0.65rem", color: m.color, opacity: 0.7 }}>{m.delta}</div>
              </div>
            ))}

            {/* Chart — spans 3 columns */}
            <div
              style={{
                gridColumn: "1 / 4",
                background: "rgba(255,255,255,0.02)",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                padding: "16px",
              }}
            >
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: "12px" }}>
                Rendimiento — últimos 30 días
              </div>
              <svg viewBox="0 0 400 60" style={{ width: "100%", height: "56px" }}>
                <defs>
                  <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6c47ff" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#6c47ff" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id="lg" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#6c47ff" />
                    <stop offset="50%" stopColor="#00d4ff" />
                    <stop offset="100%" stopColor="#c8f542" />
                  </linearGradient>
                </defs>
                <path d="M0,52 C30,48 55,38 90,30 C125,22 145,40 180,20 C210,4 235,16 270,10 C300,4 340,7 400,3" fill="none" stroke="url(#lg)" strokeWidth="2" />
                <path d="M0,52 C30,48 55,38 90,30 C125,22 145,40 180,20 C210,4 235,16 270,10 C300,4 340,7 400,3 L400,60 L0,60Z" fill="url(#hg)" />
              </svg>
            </div>

            {/* Content list */}
            <div
              style={{
                background: "rgba(255,255,255,0.02)",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                padding: "16px",
              }}
            >
              <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", marginBottom: "10px" }}>Top contenido</div>
              {[
                { t: "Tutorial de producto", v: "24.8K" },
                { t: "Behind the scenes", v: "18.3K" },
                { t: "Tip rápido", v: "12.1K" },
              ].map(c => (
                <div
                  key={c.t}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "8px",
                    gap: "8px",
                  }}
                >
                  <span style={{ fontSize: "0.68rem", color: "var(--text-secondary)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.t}</span>
                  <span style={{ fontSize: "0.68rem", fontFamily: "IBM Plex Mono, monospace", color: "#4ade80" }}>{c.v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </motion.div>
    </section>
  );
}
