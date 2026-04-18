import { ArrowRight } from "lucide-react";

const CALENDLY_URL = "https://calendly.com/tu-usuario/30min";

export default function CtaSection() {
  return (
    <section
      style={{
        padding: "120px 0",
        borderTop: "1px solid var(--border)",
        textAlign: "center",
      }}
    >
      <div className="container-narrow">
        <h2 className="heading-lg mb-6">
          ¿Listo para tener un sistema
          <br />operativo para tu <span className="serif">contenido?</span>
        </h2>

        <p
          style={{
            color: "var(--text-secondary)",
            fontSize: "1rem",
            lineHeight: 1.7,
            marginBottom: "40px",
          }}
        >
          30 minutos. Sin costo. Sin compromiso.
          <br />Analizamos tu caso y te mostramos cómo funciona.
        </p>

        <a
          href={CALENDLY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-white"
          style={{ fontSize: "0.95rem", padding: "14px 32px" }}
        >
          Agendar llamada gratis
          <ArrowRight size={15} />
        </a>

        <p
          style={{
            marginTop: "16px",
            fontSize: "0.75rem",
            color: "var(--text-muted)",
          }}
        >
          Respondemos en menos de 24hs
        </p>
      </div>
    </section>
  );
}
