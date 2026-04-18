const items = [
  "Publicás sin saber qué funcionó.",
  "Tus ideas se pierden en notas y chats.",
  "Cada área del contenido vive desconectada.",
  "No hay aprendizaje acumulado entre publicaciones.",
];

export default function Pain() {
  return (
    <section className="section" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="container-narrow text-center">
        <p
          className="mb-14"
          style={{
            fontSize: "0.75rem",
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--text-muted)",
          }}
        >
          El problema
        </p>

        <h2 className="heading-lg mb-16">
          Crear contenido sin sistema
          <br />
          es <span className="serif">trabajar el doble.</span>
        </h2>

        <div className="divider mb-0" />
        {items.map((item, i) => (
          <div
            key={i}
            className="divider"
            style={{ position: "relative" }}
          >
            <div
              style={{
                padding: "22px 0",
                borderBottom: "1px solid var(--border)",
                textAlign: "left",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "16px",
              }}
            >
              <span
                style={{
                  fontFamily: "IBM Plex Mono, monospace",
                  fontSize: "0.7rem",
                  color: "var(--text-muted)",
                  minWidth: "24px",
                }}
              >
                0{i + 1}
              </span>
              <span
                style={{
                  flex: 1,
                  fontSize: "1.05rem",
                  color: "var(--text-secondary)",
                  fontWeight: 400,
                }}
              >
                {item}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
