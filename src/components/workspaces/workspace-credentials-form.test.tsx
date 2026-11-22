import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  WorkspaceCredentialsForm,
  collectCredentialValues,
  type WorkspaceCredentialSection,
} from "./workspace-credentials-form";

const noop = () => {};

const SECTIONS: WorkspaceCredentialSection[] = [
  {
    key: "instagram",
    label: "Instagram",
    description: "Cuenta profesional conectada a una página de Facebook.",
    instructions: ["Abrí Meta for Developers.", "Generá un token de larga duración."],
    fields: [
      { key: "instagram.accessToken", label: "Access token", configured: true },
      { key: "instagram.businessId", label: "ID de la cuenta", configured: false, description: "Es un número de 15 a 17 dígitos." },
    ],
  },
  {
    key: "tiktok",
    label: "TikTok",
    instructions: <p>Creá una app en TikTok for Developers.</p>,
    fields: [
      { key: "tiktok.clientKey", label: "Client key", configured: false },
      { key: "tiktok.clientSecret", label: "Client secret", configured: true },
    ],
  },
  {
    key: "youtube",
    label: "YouTube",
    fields: [{ key: "youtube.apiKey", label: "API key", configured: false }],
  },
  {
    key: "openrouter",
    label: "OpenRouter",
    fields: [{ key: "openrouter.apiKey", label: "API key", configured: true }],
  },
];

// 3 unconfigured fields (businessId, clientKey, youtube apiKey) and 3 configured ones.
const UNCONFIGURED = 3;
const CONFIGURED = 3;

function render(props: Partial<React.ComponentProps<typeof WorkspaceCredentialsForm>> = {}) {
  return renderToStaticMarkup(<WorkspaceCredentialsForm workspaceName="AI Growth" sections={SECTIONS} onSave={noop} {...props} />);
}

function count(html: string, needle: string) {
  return html.split(needle).length - 1;
}

/** Shadow *utilities* only: `transition-[color,box-shadow]` is not a shadow. */
function shadowUtilities(html: string) {
  const tokens = [...html.matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/));
  return tokens.filter((token) => /^(?:[\w-]+:)*(?:drop-)?shadow(?:-|$)/.test(token));
}

describe("collectCredentialValues", () => {
  const sections = SECTIONS;

  it("returns nothing when nothing was typed, so a blank form never overwrites anything", () => {
    expect(collectCredentialValues(sections, {}, {})).toEqual({});
  });

  it("returns only the filled fields, trimmed, keyed by field.key", () => {
    expect(
      collectCredentialValues(
        sections,
        { "instagram.businessId": "  17841400000000000\n", "tiktok.clientKey": "ck_abc", "youtube.apiKey": "" },
        {},
      ),
    ).toEqual({ "instagram.businessId": "17841400000000000", "tiktok.clientKey": "ck_abc" });
  });

  it("treats whitespace-only values as blank", () => {
    expect(collectCredentialValues(sections, { "youtube.apiKey": " \t\n  " }, {})).toEqual({});
  });

  it("ignores a configured field unless the user chose to replace it", () => {
    const drafts = { "instagram.accessToken": "stale", "openrouter.apiKey": "sk-new" };
    expect(collectCredentialValues(sections, drafts, {})).toEqual({});
    expect(collectCredentialValues(sections, drafts, { "openrouter.apiKey": true })).toEqual({ "openrouter.apiKey": "sk-new" });
    expect(collectCredentialValues(sections, drafts, { "openrouter.apiKey": false })).toEqual({});
  });

  it("replacing a field but leaving it blank does not send it", () => {
    expect(collectCredentialValues(sections, { "openrouter.apiKey": "" }, { "openrouter.apiKey": true })).toEqual({});
    expect(collectCredentialValues(sections, {}, { "openrouter.apiKey": true })).toEqual({});
  });

  it("ignores drafts for keys that are not in the sections (e.g. another workspace's fields)", () => {
    expect(collectCredentialValues(sections, { "ghost.token": "x", "youtube.apiKey": "yt" }, {})).toEqual({ "youtube.apiKey": "yt" });
  });

  it("is not fooled by prototype property names used as keys", () => {
    const odd: WorkspaceCredentialSection[] = [
      { key: "odd", label: "Odd", fields: [{ key: "constructor", label: "Constructor", configured: false }, { key: "toString", label: "toString", configured: false }] },
    ];
    expect(collectCredentialValues(odd, {}, {})).toEqual({});
    expect(collectCredentialValues(odd, { constructor: " v " }, {})).toEqual({ constructor: "v" });
  });

  it("does not mutate its inputs and returns a fresh object", () => {
    const drafts = { "youtube.apiKey": " yt " };
    const replacing = {};
    const first = collectCredentialValues(sections, drafts, replacing);
    const second = collectCredentialValues(sections, drafts, replacing);
    expect(drafts).toEqual({ "youtube.apiKey": " yt " });
    expect(replacing).toEqual({});
    expect(first).not.toBe(second);
  });
});

describe("WorkspaceCredentialsForm (SSR)", () => {
  const html = render();

  it("explains the section, names the workspace and keeps the intro text out of any field", () => {
    expect(html).toContain("<h2");
    expect(html).toContain(">Credenciales<");
    expect(html).toContain("AI Growth");
    // React serialises the camelCase prop; HTML attribute names are case-insensitive.
    expect(html).toMatch(/novalidate/i);
  });

  it("states that saved keys are never shown and that installation keys are not managed here", () => {
    expect(html).toContain("Las claves guardadas nunca se muestran");
    expect(html).toContain("Las claves de instalación del servidor no se gestionan acá");
    expect(html).toContain("Los campos en blanco no se modifican");
  });

  it("renders every group as a named group with its heading and label", () => {
    for (const label of ["Instagram", "TikTok", "YouTube", "OpenRouter"]) {
      expect(html).toMatch(new RegExp(`<h3[^>]*>${label}</h3>`));
    }
    expect(count(html, 'role="group"')).toBe(4);
    for (const labelledBy of html.matchAll(/role="group"[^>]*aria-labelledby="([^"]+)"|aria-labelledby="([^"]+)"[^>]*role="group"/g)) {
      const id = labelledBy[1] ?? labelledBy[2];
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("shows Guardada / No guardada per field, as text and not only as color", () => {
    expect(count(html, ">Guardada<")).toBe(CONFIGURED);
    expect(count(html, ">No guardada<")).toBe(UNCONFIGURED);
  });

  it("offers an input only where nothing is stored; saved fields show a Reemplazar action instead", () => {
    expect(count(html, "<input")).toBe(UNCONFIGURED);
    expect(count(html, ">Reemplazar<")).toBe(CONFIGURED);
    expect(html).toContain('aria-label="Reemplazar Access token (Instagram)"');
    expect(html).toContain('aria-label="Reemplazar API key (OpenRouter)"');
    expect(html).toContain('aria-label="Reemplazar Client secret (TikTok)"');
    // Same visible label in two groups stays distinguishable for assistive tech.
    expect(html).not.toContain('aria-label="Reemplazar API key"');
  });

  it("makes every input a masked, non-autofillable, non-persisted field with no stored value", () => {
    const inputs = html.match(/<input[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(UNCONFIGURED);
    for (const input of inputs) {
      expect(input).toContain('type="password"');
      expect(input).toContain('autoComplete="new-password"');
      expect(input).toContain('autoCapitalize="off"');
      expect(input).toContain('spellCheck="false"');
      expect(input).toContain('value=""');
      expect(input).not.toMatch(/value="[^"]+"/);
      // Unnamed controls are never part of a native submission (no secret in a URL before hydration).
      expect(input).not.toMatch(/\sname=/);
      expect(input).not.toContain("autoFocus");
      expect(input).not.toContain("readOnly");
    }
  });

  it("cannot put a value in the URL or send one to an implicit destination if submitted before hydration", () => {
    const formTag = /<form[^>]*>/.exec(html)?.[0] ?? "";
    const formHtml = html.slice(html.indexOf("<form"), html.indexOf("</form>") + "</form>".length);
    expect(formTag).toContain('method="post"');
    expect(formTag).not.toMatch(/method="get"/i);
    expect(formTag).not.toMatch(/\saction=/);
    // No control in the form is named, so a native submission serialises nothing at all.
    expect(formHtml).not.toMatch(/\sname=/);
    expect(html).not.toMatch(/\sform(?:action|method|target)=/);
    // The only submit control is the explicit «Guardar»; every other button is type="button".
    const buttons = formHtml.match(/<button[^>]*>/g) ?? [];
    expect(buttons.filter((button) => button.includes('type="submit"'))).toHaveLength(1);
    expect(buttons.filter((button) => !button.includes('type="submit"')).every((button) => button.includes('type="button"'))).toBe(true);
  });

  it("uses one constant placeholder that reveals nothing about a stored value", () => {
    const placeholders = new Set([...html.matchAll(/placeholder="([^"]*)"/g)].map((match) => match[1]));
    expect([...placeholders]).toEqual(["Pegá el valor"]);
    // No mask characters in any visible text or attribute value (class names are not content).
    const visibleText = html.replace(/<[^>]*>/g, " ");
    const attributeValues = [...html.matchAll(/\s(?:placeholder|aria-label|value|title)="([^"]*)"/g)].map((match) => match[1]).join(" ");
    expect(visibleText).not.toMatch(/[•●·*]/);
    expect(attributeValues).not.toMatch(/[•●·*]/);
  });

  it("associates every label, hint and status with a real element", () => {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const target of html.matchAll(/\sfor="([^"]+)"/g)) expect(ids).toContain(target[1]);
    for (const refs of html.matchAll(/aria-(?:describedby|labelledby)="([^"]+)"/g)) {
      for (const id of refs[1].split(/\s+/)) expect(ids).toContain(id);
    }
    expect(count(html, "<label")).toBe(UNCONFIGURED);
  });

  it("shows the field description and links it to its input", () => {
    expect(html).toContain("Es un número de 15 a 17 dígitos.");
    expect(html).toContain("Cuenta profesional conectada a una página de Facebook.");
    const input = (html.match(/<input[^>]*>/g) ?? []).find((tag) => tag.includes("Pegá el valor")) ?? "";
    expect(input).toMatch(/aria-describedby="[^"]+"/);
  });

  it("collapses per-group instructions behind a keyboard-friendly disclosure", () => {
    expect(count(html, "<details")).toBe(2);
    expect(count(html, "<summary")).toBe(2);
    expect(count(html, ">Instrucciones<")).toBe(2);
    expect(html).not.toContain("<details open");
    // A plain string[] becomes a numbered list; a React node is rendered as is.
    expect(html).toMatch(/<ol[^>]*><li>Abrí Meta for Developers\.<\/li><li>Generá un token de larga duración\.<\/li><\/ol>/);
    expect(html).toContain("<p>Creá una app en TikTok for Developers.</p>");
  });

  it("starts quiet: no alert, no success message, not busy, and Guardar is inert because nothing was typed", () => {
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("Guardamos");
    expect(html).not.toContain("aria-busy");
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain('type="submit"');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*aria-disabled="true"/);
    expect(html).toContain(">Guardar<");
    // Not natively disabled: focus must survive a save.
    expect(html).not.toMatch(/<button[^>]*type="submit"[^>]*\sdisabled/);
  });

  it("is flat: no shadows, gradients or backdrops, and a full-width action on small screens", () => {
    expect(shadowUtilities(html)).toEqual([]);
    expect(html).not.toContain("gradient");
    expect(html).not.toContain("backdrop");
    expect(html).toContain("w-full sm:w-auto");
  });

  it("never renders any extra property a caller might attach to the data", () => {
    const leaky = [
      {
        key: "leak",
        label: "Leak",
        value: "SECRET-SECTION-VALUE",
        fields: [
          {
            key: "leak.token",
            label: "Token",
            configured: true,
            value: "SECRET-FIELD-VALUE",
            storedValue: "SECRET-STORED",
            defaultValue: "SECRET-DEFAULT",
            maskedValue: "sk-••••1234",
          },
          { key: "leak.id", label: "Id", configured: false, value: "SECRET-UNSET", defaultValue: "SECRET-DEFAULT-2" },
        ],
      },
    ] as unknown as WorkspaceCredentialSection[];
    const out = render({ sections: leaky });
    expect(out).not.toContain("SECRET");
    expect(out).not.toContain("sk-");
    expect(out).not.toContain("1234");
    expect(out).not.toMatch(/value="[^"]+"/);
  });

  it("escapes workspace and section text instead of injecting markup", () => {
    const out = render({ workspaceName: '<img src=x onerror="alert(1)">', sections: [{ key: "x", label: "<b>X</b>", fields: [{ key: "x.a", label: "<i>A</i>", configured: false }] }] });
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<b>");
    expect(out).not.toContain("<i>");
    expect(out).toContain("&lt;b&gt;X&lt;/b&gt;");
  });

  it("shows the request error as an alert and keeps it out of the success channel", () => {
    const failed = render({ errorMessage: "El proveedor rechazó el token." });
    expect(failed).toMatch(/role="alert"[^>]*>El proveedor rechazó el token\.</);
    expect(failed).not.toContain("Guardamos");
  });

  it("shows the loading state: busy form, announced progress, read-only inputs, locked replace buttons", () => {
    const loading = render({ isLoading: true });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("Guardando…");
    expect(loading).toContain("Guardando credenciales…");
    expect(loading).toContain('aria-disabled="true"');
    expect((loading.match(/<input[^>]*>/g) ?? []).every((input) => input.includes("readOnly"))).toBe(true);
    expect((loading.match(/<button[^>]*aria-label="Reemplazar[^>]*>/g) ?? []).every((button) => button.includes("disabled"))).toBe(true);
    expect(count(loading, "<input")).toBe(UNCONFIGURED);
  });

  it("locks every control when disabled", () => {
    const locked = render({ disabled: true });
    expect((locked.match(/<input[^>]*>/g) ?? []).every((input) => input.includes("disabled"))).toBe(true);
    expect((locked.match(/<button[^>]*>/g) ?? []).every((button) => button.includes("disabled"))).toBe(true);
  });

  it("can hide its header and keeps an accessible name on the form", () => {
    const headless = render({ hideHeader: true });
    expect(headless).not.toContain("<h2");
    expect(headless).toContain('aria-label="Credenciales"');
    // The security notes are not part of the header: they stay.
    expect(headless).toContain("Las claves de instalación del servidor no se gestionan acá");
  });

  it("names the form from its heading when the header is shown", () => {
    const labelledBy = /<form[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1] ?? "";
    expect(labelledBy).toBeTruthy();
    expect(html).toContain(`id="${labelledBy}"`);
  });

  it("with only saved fields it renders no input at all, and still never prefills anything", () => {
    const saved = render({ sections: [SECTIONS[0], { ...SECTIONS[1], fields: [SECTIONS[1].fields[1]] }].map((section) => ({ ...section, fields: section.fields.filter((field) => field.configured) })) });
    expect(count(saved, "<input")).toBe(0);
    expect(count(saved, ">Reemplazar<")).toBe(2);
    expect(saved).not.toContain("No guardada");
  });

  it("copes with no sections or only empty sections, without a pointless Guardar", () => {
    for (const sections of [[], [{ key: "empty", label: "Vacía", fields: [] }]]) {
      const empty = render({ sections });
      expect(empty).toContain("No hay credenciales para configurar en este espacio de trabajo.");
      expect(empty).not.toContain('type="submit"');
      expect(empty).not.toContain("<form");
      expect(empty).not.toContain("Vacía");
    }
  });

  it("skips empty sections but keeps the rest", () => {
    const mixed = render({ sections: [{ key: "empty", label: "Vacía", fields: [] }, SECTIONS[2]] });
    expect(mixed).not.toContain("Vacía");
    expect(mixed).toContain("YouTube");
    expect(count(mixed, 'role="group"')).toBe(1);
  });

  it("accepts a long workspace name and long labels without layout hooks that overflow", () => {
    const long = "Un espacio de trabajo con un nombre extremadamente largo que no entra en la pantalla de un teléfono";
    const out = render({ workspaceName: long });
    expect(out).toContain(long);
    expect(out).toContain("break-words");
  });
});
