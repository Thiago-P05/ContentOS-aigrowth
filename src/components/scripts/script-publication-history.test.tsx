import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PublicationHistory, PublicationReceipt, type PublicationHistoryProps } from "./script-publication-history";
import type { PublicationJob } from "./script-publication-model";

const stamp = "2026-11-23T10:00:00.000Z";
const job = (overrides: Partial<PublicationJob> = {}): PublicationJob => ({
  id: "abcdef12-0000-4000-8000-000000000000", connectionId: "ig-pub", platform: "instagram", caption: "Hola", status: "processing",
  remotePostId: null, errorCode: null, updatedAt: stamp, createdAt: stamp, version: 2, ...overrides,
});

function render(props: Partial<PublicationHistoryProps> = {}) {
  return renderToStaticMarkup(
    <PublicationHistory
      history={{ status: "ready", message: null }}
      jobs={[]}
      notes={{}}
      refreshing={[]}
      accountLabelFor={(id) => (id === "ig-pub" ? "@marca_ig" : id === "tt-up" ? "@marca_tt" : null)}
      onReload={() => undefined}
      onRefresh={() => undefined}
      {...props}
    />,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("publication receipt from the current job", () => {
  it.each([
    ["failed", "instagram", "No se publicó"],
    ["published", "instagram", "Publicado"],
    ["sent_to_tiktok", "tiktok", "Enviado a TikTok"],
  ] as const)("renders %s immediately, without a pending message", (status, platform, label) => {
    const html = text(renderToStaticMarkup(<PublicationReceipt job={job({ status, platform })} account="@marca" />));
    expect(html).toContain(label);
    expect(html).not.toMatch(/Pedido recibido|todavía no hay un resultado final/);
    if (platform === "tiktok") expect(html).not.toContain("Publicado");
  });
});

describe("publication history", () => {
  it("says so when the script has never been published, and offers to reload", () => {
    const html = render();
    expect(text(html)).toContain("Este guion todavía no se publicó ni se envió a ninguna red.");
    expect(text(html)).toContain("Actualizar historial");
    expect(html).not.toContain("<ul");
  });

  it("labels the unrelated history and its empty state without implying a script exists", () => {
    const html = text(render({ unlinked: true }));
    expect(html).toContain("Historial de publicaciones sin guion");
    expect(html).toContain("Todavía no hay publicaciones sin guion.");
    expect(html).not.toMatch(/este guion/i);
  });

  it("shows loading without claiming the history is empty", () => {
    const html = render({ history: { status: "loading", message: null } });
    expect(text(html)).toContain("Cargando el historial…");
    expect(text(html)).not.toContain("todavía no se publicó");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>/);
  });

  it("explains a history failure and that publishing is unavailable meanwhile", () => {
    const html = render({ history: { status: "error", message: "No pudimos cargar el historial." } });
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("No pudimos cargar el historial. Mientras tanto no se puede publicar desde acá.");
  });

  it("shows network, account, status, text and a short reference for each job", () => {
    const html = text(render({ jobs: [job({ caption: "Texto del Reel" })] }));
    expect(html).toContain("Instagram · @marca_ig");
    expect(html).toContain("Procesando en Instagram");
    expect(html).toContain("Texto: Texto del Reel");
    expect(html).toContain("Ref. abcdef12");
  });

  it("names an account that is no longer connected instead of leaving it blank", () => {
    expect(text(render({ jobs: [job({ connectionId: "gone" })] }))).toContain("Instagram · Cuenta ya no conectada");
  });

  it("never calls a TikTok inbox delivery «Publicado»", () => {
    const html = text(render({ jobs: [job({ platform: "tiktok", connectionId: "tt-up", status: "sent_to_tiktok" })] }));
    expect(html).toContain("Enviado a TikTok");
    expect(html).not.toContain("Publicado");
    expect(html).toContain("ContentOS no publica en TikTok ni confirma que lo hayas publicado");
  });

  it("offers a manual refresh only for jobs that can still change, with a distinct accessible name per job", () => {
    const html = render({ jobs: [
      job({ id: "11111111-0000-4000-8000-000000000000", status: "processing" }),
      job({ id: "22222222-0000-4000-8000-000000000000", status: "published" }),
      job({ id: "33333333-0000-4000-8000-000000000000", status: "failed", errorCode: "provider_rejected" }),
      job({ id: "44444444-0000-4000-8000-000000000000", status: "uncertain", errorCode: "provider_result_unknown" }),
    ] });
    expect(html.match(/Actualizar estado de la publicación en Instagram/g)).toHaveLength(2);
    expect(html).toContain("Actualizar estado de la publicación en Instagram 11111111");
    expect(html).toContain("Actualizar estado de la publicación en Instagram 44444444");
    expect(html).not.toContain("Actualizar estado de la publicación en Instagram 22222222");
    expect(html).not.toContain("Actualizar estado de la publicación en Instagram 33333333");
  });

  it("disables every refresh button while one refresh is in flight", () => {
    const html = render({ jobs: [job(), job({ id: "99999999-0000-4000-8000-000000000000" })], refreshing: ["abcdef12-0000-4000-8000-000000000000"] });
    const buttons = html.match(/<button[^>]*Actualizar estado de la publicación[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => /disabled/.test(button))).toBe(true);
  });

  it("shows the note of a refresh that brought nothing new, or failed, as a polite status", () => {
    const html = render({ jobs: [job()], notes: { "abcdef12-0000-4000-8000-000000000000": "Sin novedades por ahora." } });
    expect(html).toMatch(/<p role="status"[^>]*>Sin novedades por ahora\.<\/p>/);
  });

  it("truncates a very long caption in the history instead of dumping all of it", () => {
    const html = text(render({ jobs: [job({ caption: "x".repeat(2200) })] }));
    expect(html).toContain("x".repeat(160) + "…");
    expect(html).not.toContain("x".repeat(161));
  });

  it("tells the person why a job failed, and that an uncertain one must be checked on the network first", () => {
    const failed = text(render({ jobs: [job({ status: "failed", errorCode: "provider_rejected" })] }));
    expect(failed).toContain("No se publicó");
    expect(failed).toContain("Instagram rechazó el contenido");
    const uncertain = text(render({ jobs: [job({ status: "uncertain", errorCode: "provider_result_unknown" })] }));
    expect(uncertain).toContain("Resultado incierto");
    expect(uncertain).toContain("revisá el perfil de la cuenta para no duplicar la publicación");
  });
});
