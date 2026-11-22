import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CREDENTIAL_KEYS, type CredentialKey, type CredentialStatus } from "@/lib/workspace-credential-types";
import { CREDENTIAL_GROUPS, CREDENTIAL_LABELS } from "./credentials-model";
import { CredentialsView, type CredentialsViewProps } from "./credentials-view";

const noop = () => {};

function status(configured: readonly CredentialKey[] = []): CredentialStatus {
  return Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: configured.includes(key) }])) as CredentialStatus;
}

function render(props: Partial<CredentialsViewProps> = {}) {
  return renderToStaticMarkup(
    <CredentialsView
      workspaceName="Marca A"
      phase="ready"
      status={status()}
      error={null}
      saveError={null}
      saving={false}
      onRetry={noop}
      onSave={noop}
      {...props}
    />,
  );
}

const count = (html: string, needle: string) => html.split(needle).length - 1;
const decode = (text: string) => text.replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"');

/** `[label text, for id]` of every <label>, and the ids of every <input>. */
function labelsAndInputs(html: string) {
  const labels = [...html.matchAll(/<label[^>]*\sfor="([^"]+)"[^>]*>([^<]*)<\/label>/g)].map((match) => ({ id: match[1], text: decode(match[2]) }));
  const inputs = [...html.matchAll(/<input[^>]*\sid="([^"]+)"[^>]*>/g)].map((match) => match[1]);
  return { labels, inputs };
}

describe("CredentialsView: the 12 fields", () => {
  const html = render();
  const { labels, inputs } = labelsAndInputs(html);

  it("shows the 12 labels, one per key, grouped under Instagram, TikTok, YouTube and OpenRouter", () => {
    expect(labels.map((label) => label.text)).toEqual(CREDENTIAL_KEYS.map((key) => CREDENTIAL_LABELS[key]));
    expect(labels).toHaveLength(12);
    for (const name of ["Instagram", "TikTok", "YouTube", "OpenRouter"]) expect(html).toMatch(new RegExp(`<h3[^>]*>${name}</h3>`));
    expect(count(html, 'role="group"')).toBe(4);
    for (const group of CREDENTIAL_GROUPS) expect(html).toContain(`data-section="${group.id}"`);
  });

  it("associates each label with a real input of its own, by id", () => {
    expect(inputs).toHaveLength(12);
    expect(new Set(inputs).size).toBe(12);
    expect(new Set(labels.map((label) => label.id)).size).toBe(12);
    for (const label of labels) expect(inputs).toContain(label.id);
  });

  it("keeps each field inside the group it belongs to, in the API's order", () => {
    for (const group of CREDENTIAL_GROUPS) {
      const start = html.indexOf(`data-section="${group.id}"`);
      const next = html.indexOf('data-section="', start + 1);
      const block = html.slice(start, next === -1 ? undefined : next);
      const inBlock = [...block.matchAll(/<label[^>]*>([^<]*)<\/label>/g)].map((match) => decode(match[1]));
      expect(inBlock).toEqual(group.keys.map((key) => CREDENTIAL_LABELS[key]));
    }
  });

  it("starts every field as «No guardada» with an empty masked input, unnamed and not prefilled", () => {
    expect(count(html, ">No guardada<")).toBe(12);
    expect(count(html, ">Guardada<")).toBe(0);
    const tags = html.match(/<input[^>]*>/g) ?? [];
    expect(tags).toHaveLength(12);
    for (const tag of tags) {
      expect(tag).toContain('type="password"');
      expect(tag).toContain('value=""');
      expect(tag).not.toMatch(/\sname=/);
      expect(tag).toContain('autoComplete="new-password"');
    }
  });

  it("shows «Guardada» and a Reemplazar action named after the field and its group, and no input, when all are stored", () => {
    const stored = render({ status: status([...CREDENTIAL_KEYS]) });
    expect(count(stored, ">Guardada<")).toBe(12);
    expect(count(stored, ">No guardada<")).toBe(0);
    expect(count(stored, "<input")).toBe(0);
    expect(count(stored, ">Reemplazar<")).toBe(12);
    for (const group of CREDENTIAL_GROUPS) {
      for (const key of group.keys) expect(stored).toContain(`aria-label="Reemplazar ${CREDENTIAL_LABELS[key]} (${group.label})"`);
    }
    expect(stored).not.toMatch(/value="[^"]+"/);
  });

  it("maps each key's state to its own field only", () => {
    const configured: CredentialKey[] = ["INSTAGRAM_ACCESS_TOKEN", "YOUTUBE_CLIENT_SECRET", "OPENROUTER_API_KEY_TRANSCRIPTION"];
    const mixed = render({ status: status(configured) });
    expect(count(mixed, ">Guardada<")).toBe(3);
    expect(count(mixed, ">No guardada<")).toBe(9);
    expect(count(mixed, "<input")).toBe(9);
    for (const key of CREDENTIAL_KEYS) {
      const withInput = mixed.includes(`>${CREDENTIAL_LABELS[key]}</label>`);
      expect(withInput).toBe(!configured.includes(key));
    }
  });
});

describe("CredentialsView: honest, per-group messages", () => {
  it("states, per OAuth group, whether the workspace has its own pair or the installation applies", () => {
    const html = render({ status: status(["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "TIKTOK_CLIENT_KEY"]) });
    expect(html).toContain("Este espacio de trabajo tiene su propia pareja de Client ID de Instagram y Client secret de Instagram.");
    expect(html).toContain("Falta cargar: Client secret de TikTok.");
    expect(html).toContain("Hasta completar la pareja no se pueden conectar cuentas de TikTok en este espacio de trabajo");
    expect(html).toContain("no se usa ninguno de los dos ni se completa con la configuración de la instalación");
    // The installation only applies with NO own pair: it is said for YouTube below, never for the half pair above.
    expect(count(html, "se usa la configuración de la instalación, si está disponible")).toBe(1);
    expect(html).toContain("Sin pareja propia. Al conectar cuentas de YouTube se usa la configuración de la instalación, si está disponible.");
  });

  it("says the manual Instagram token and user ID are saved but do not connect an account yet, linked to their inputs", () => {
    const html = render();
    expect(count(html, "Se guarda, pero todavía no conecta ninguna cuenta.")).toBe(2);
    const tag = (html.match(/<input[^>]*>/g) ?? []).find((candidate) => candidate.includes("-s0-f2-input")) ?? "";
    expect(tag).toMatch(/aria-describedby="[^"]*-s0-f2-description[^"]*"/);
  });

  it("says OpenRouter keys are encrypted but not used yet, without promising anything", () => {
    const html = render();
    expect(html).toContain("Se guardan cifradas. Por ahora los agentes actuales no las usan: guardarlas no activa ni valida nada.");
    expect(html).toContain("Respaldo general. Es independiente: no se comparte con las claves de arriba.");
    expect(html).not.toMatch(/habilita|queda activa|ya podés (usar|conectar)/i);
  });

  it("explains how to get each group's credentials behind a collapsed disclosure", () => {
    const html = render();
    expect(count(html, "<details")).toBe(4);
    expect(html).not.toContain("<details open");
    expect(count(html, ">Instrucciones<")).toBe(4);
    expect(html).toContain("Por ahora los agentes actuales no usan estas claves.");
    expect(html).toContain("El token de acceso manual y el ID de usuario se guardan, pero por ahora no conectan ninguna cuenta.");
  });

  it("says saved keys are never shown and that installation keys are not managed here", () => {
    const html = render();
    expect(html).toContain("Las claves guardadas nunca se muestran");
    expect(html).toContain("Las claves de instalación del servidor no se gestionan acá");
    expect(html).toContain("Los campos en blanco no se modifican.");
  });

  it("never prints a raw key name", () => {
    for (const html of [render(), render({ status: status([...CREDENTIAL_KEYS]) })]) {
      for (const key of CREDENTIAL_KEYS) expect(html).not.toContain(key);
      expect(html).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
    }
  });
});

describe("CredentialsView: states", () => {
  it("loading: a status line, no form, nothing guessed", () => {
    const html = render({ phase: "loading", status: null });
    expect(html).toContain("Cargando credenciales…");
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("No guardada");
    expect(html).not.toContain('role="alert"');
  });

  it("ready without a status is still loading, never an empty form", () => {
    const html = render({ phase: "ready", status: null });
    expect(html).toContain("Cargando credenciales…");
    expect(html).not.toContain("<form");
  });

  it("error: a fixed alert with Reintentar, no form, no false status", () => {
    const html = render({ phase: "error", status: null, error: "No pudimos cargar las credenciales. Probá de nuevo." });
    expect(html).toMatch(/role="alert"[^>]*>.*No pudimos cargar las credenciales\. Probá de nuevo\./);
    expect(html).toContain(">Reintentar<");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("No guardada");
    expect(html).not.toContain('type="submit"');
  });

  it("error without a message falls back to a fixed one and still offers the retry", () => {
    const html = render({ phase: "error", status: null, error: null });
    expect(html).toContain("No pudimos cargar las credenciales. Probá de nuevo.");
    expect(html).toContain(">Reintentar<");
  });

  it("error ignores a status it might still hold: a failure is not shown over a stale status", () => {
    const html = render({ phase: "error", status: status([...CREDENTIAL_KEYS]), error: "No pudimos cargar las credenciales. Probá de nuevo." });
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("<form");
  });

  it("save error: shown as an alert by the form, which keeps its fields", () => {
    const html = render({ saveError: "No pudimos guardar las credenciales. Probá de nuevo." });
    expect(html).toMatch(/role="alert"[^>]*>No pudimos guardar las credenciales\. Probá de nuevo\./);
    expect(count(html, "<input")).toBe(12);
  });

  it("saving: the form is busy and read-only", () => {
    const html = render({ saving: true });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Guardando…");
    expect((html.match(/<input[^>]*>/g) ?? []).every((tag) => tag.includes("readOnly"))).toBe(true);
  });

  it("is the section the navigation targets: one heading that can take focus, one h2, no h1", () => {
    const html = render();
    expect(html).toMatch(/<section id="workspace-credentials" aria-labelledby="workspace-credentials-heading"/);
    expect(html).toMatch(/<h2 id="workspace-credentials-heading"[^>]*tabindex="-1"[^>]*>Credenciales<\/h2>/i);
    expect(count(html, "<h2")).toBe(1);
    expect(count(html, "<h1")).toBe(0);
    // The form's own header is hidden: its name comes from aria-label, so there is no second «Credenciales» heading.
    expect(html).toContain('aria-label="Credenciales"');
  });

  it("is flat: no shadows or gradients", () => {
    const html = render();
    const tokens = [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
    expect(tokens.filter((token) => /^(?:[\w-]+:)*(?:drop-)?shadow(?:-|$)/.test(token))).toEqual([]);
    expect(html).not.toContain("gradient");
  });

  it("renders no extra property the status might carry", () => {
    const leaky = Object.fromEntries(
      CREDENTIAL_KEYS.map((key) => [key, { configured: key === "INSTAGRAM_CLIENT_SECRET", value: "SECRET-VALUE", masked: "sk-••••1234", fallback: "SECRET-FALLBACK" }]),
    ) as unknown as CredentialStatus;
    const html = render({ status: leaky });
    expect(html).not.toContain("SECRET");
    expect(html).not.toContain("sk-");
    expect(html).not.toContain("1234");
  });
});
