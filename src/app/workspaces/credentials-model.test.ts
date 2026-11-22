import { describe, expect, it } from "vitest";
import { CREDENTIAL_KEYS, type CredentialKey, type CredentialStatus } from "@/lib/workspace-credential-types";
import {
  CREDENTIALS_HEADING_ID,
  CREDENTIALS_HREF,
  CREDENTIAL_GROUPS,
  CREDENTIAL_LABELS,
  affectsConnectionProviders,
  buildCredentialSections,
  describeGroup,
  markSaved,
  oauthPairState,
  parseCredentialStatus,
  shouldFocusCredentialsAfterActivation,
  toCredentialValues,
} from "./credentials-model";

function status(configured: readonly CredentialKey[] = []): CredentialStatus {
  return Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: configured.includes(key) }])) as CredentialStatus;
}

const group = (id: string) => {
  const found = CREDENTIAL_GROUPS.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no group ${id}`);
  return found;
};

describe("labels and groups", () => {
  it("has exactly the 10 documented labels, all different, one per key", () => {
    expect(Object.keys(CREDENTIAL_LABELS).sort()).toEqual([...CREDENTIAL_KEYS].sort());
    expect(CREDENTIAL_KEYS).toHaveLength(10);
    expect(Object.values(CREDENTIAL_LABELS)).toEqual([
      "Client ID de Instagram",
      "Client secret de Instagram",
      "Token de acceso manual de Instagram",
      "ID de usuario de Instagram",
      "Client key de TikTok",
      "Client secret de TikTok",
      "Client ID de YouTube",
      "Client secret de YouTube",
      "Clave para análisis de contenido",
      "Clave para transcripción de reels",
    ]);
    expect(new Set(Object.values(CREDENTIAL_LABELS)).size).toBe(10);
  });

  it("puts every key in exactly one group, in four groups, in a stable order", () => {
    expect(CREDENTIAL_GROUPS.map((candidate) => candidate.id)).toEqual(["instagram", "tiktok", "youtube", "openrouter"]);
    expect(CREDENTIAL_GROUPS.flatMap((candidate) => candidate.keys)).toEqual([...CREDENTIAL_KEYS]);
  });

  it("builds sections whose field keys are the API's keys, with `configured` taken from the status", () => {
    const sections = buildCredentialSections(status(["INSTAGRAM_CLIENT_ID", "OPENROUTER_API_KEY_ANALYSIS"]));
    expect(sections.map((section) => section.key)).toEqual(["instagram", "tiktok", "youtube", "openrouter"]);
    const fields = sections.flatMap((section) => section.fields);
    expect(fields.map((field) => field.key)).toEqual([...CREDENTIAL_KEYS]);
    expect(fields.filter((field) => field.configured).map((field) => field.key)).toEqual(["INSTAGRAM_CLIENT_ID", "OPENROUTER_API_KEY_ANALYSIS"]);
    for (const field of fields) expect(field.label).toBe(CREDENTIAL_LABELS[field.key as CredentialKey]);
  });

  it("exposes the anchor the navigation points at", () => {
    expect(CREDENTIALS_HREF).toBe(`#${CREDENTIALS_HEADING_ID}`);
    expect(CREDENTIALS_HEADING_ID).toBe("workspace-credentials-heading");
  });
});

describe("pair state and honest group copy", () => {
  const pair = group("instagram").pair!;

  it("a pair is complete only with both halves", () => {
    expect(oauthPairState(status(), pair)).toBe("none");
    expect(oauthPairState(status(["INSTAGRAM_CLIENT_ID"]), pair)).toBe("incomplete");
    expect(oauthPairState(status(["INSTAGRAM_CLIENT_SECRET"]), pair)).toBe("incomplete");
    expect(oauthPairState(status(["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]), pair)).toBe("complete");
  });

  it("only the three social providers have a pair, and the manual Instagram fields are not part of it", () => {
    expect(CREDENTIAL_GROUPS.filter((candidate) => candidate.pair).map((candidate) => candidate.id)).toEqual(["instagram", "tiktok", "youtube"]);
    expect(group("instagram").pair).toEqual(["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]);
    expect(group("tiktok").pair).toEqual(["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]);
    expect(group("youtube").pair).toEqual(["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]);
    expect(pair).not.toContain("INSTAGRAM_ACCESS_TOKEN");
    expect(pair).not.toContain("INSTAGRAM_USER_ID");
  });

  it("without an own pair, says the installation configuration applies, if available, and never states what it has", () => {
    const text = describeGroup(group("tiktok"), status());
    expect(text).toContain("Sin pareja propia");
    expect(text).toContain("configuración de la instalación, si está disponible");
    expect(text).toContain("TikTok");
    expect(text).toContain("completá los dos campos");
  });

  it("with half a pair, names what is missing and says connecting that provider is unavailable until the pair is complete (the backend resolves no app: no mixing, no fallback)", () => {
    const text = describeGroup(group("youtube"), status(["YOUTUBE_CLIENT_ID"]));
    expect(text).toContain("Falta cargar: Client secret de YouTube");
    expect(text).not.toContain("Falta cargar: Client ID de YouTube");
    expect(text).toContain("Hasta completar la pareja no se pueden conectar cuentas de YouTube en este espacio de trabajo");
    expect(text).toContain("no se usa ninguno de los dos ni se completa con la configuración de la instalación");
    const other = describeGroup(group("youtube"), status(["YOUTUBE_CLIENT_SECRET"]));
    expect(other).toContain("Falta cargar: Client ID de YouTube");
  });

  it("with half a pair, never claims the installation's configuration is used or available (that is only true with no own pair at all)", () => {
    for (const [id, halves] of [
      ["instagram", ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]],
      ["tiktok", ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]],
      ["youtube", ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]],
    ] as const) {
      for (const stored of halves) {
        const text = describeGroup(group(id), status([stored]));
        expect(oauthPairState(status([stored]), group(id).pair!)).toBe("incomplete");
        expect(text, `${stored}`).not.toMatch(/se usa la configuración de la instalación/);
        expect(text, `${stored}`).not.toMatch(/si está disponible/);
        expect(text, `${stored}`).toContain("no se pueden conectar cuentas");
      }
    }
  });

  it("keeps the three states distinct: only «none» may use the installation, only «complete» uses the own pair", () => {
    const pairOf = (id: string) => group(id).pair!;
    const none = describeGroup(group("tiktok"), status());
    const incomplete = describeGroup(group("tiktok"), status(["TIKTOK_CLIENT_KEY"]));
    const complete = describeGroup(group("tiktok"), status(["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]));
    expect(oauthPairState(status(), pairOf("tiktok"))).toBe("none");
    expect(none).toMatch(/se usa la configuración de la instalación, si está disponible/);
    expect(none).not.toContain("no se pueden conectar cuentas");
    expect(complete).toContain("Se usa al conectar cuentas de TikTok");
    expect(complete).not.toMatch(/se usa la configuración de la instalación/);
    expect(complete).not.toContain("no se pueden conectar cuentas");
    expect(new Set([none, incomplete, complete]).size).toBe(3);
  });

  it("with a full pair, says it is the workspace's own, used when connecting accounts, and not mixed with the installation's", () => {
    const text = describeGroup(group("instagram"), status(["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]));
    expect(text).toContain("propia pareja");
    expect(text).toContain("al conectar cuentas de Instagram");
    expect(text).toContain("no se mezcla con la de la instalación");
  });

  it("OAuth copy depends only on the pair: the manual token/ID never change it", () => {
    const base = describeGroup(group("instagram"), status());
    expect(describeGroup(group("instagram"), status(["INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID"]))).toBe(base);
  });

  it("says the manual Instagram token and user ID are saved but do not connect an account yet", () => {
    const fields = buildCredentialSections(status()).find((section) => section.key === "instagram")!.fields;
    const byKey = Object.fromEntries(fields.map((field) => [field.key, field.description]));
    expect(byKey.INSTAGRAM_ACCESS_TOKEN).toBe("Se guarda, pero todavía no conecta ninguna cuenta.");
    expect(byKey.INSTAGRAM_USER_ID).toBe("Se guarda, pero todavía no conecta ninguna cuenta.");
    expect(byKey.INSTAGRAM_CLIENT_ID).toBeUndefined();
    expect(byKey.INSTAGRAM_CLIENT_SECRET).toBeUndefined();
  });

  it("says OpenRouter keys are stored encrypted, not used by the current agents yet, and promises nothing", () => {
    const text = describeGroup(group("openrouter"), status());
    expect(text).toContain("cifradas");
    expect(text).toContain("los agentes actuales no las usan");
    expect(text).toContain("no activa ni valida nada");
    expect(text).not.toMatch(/habilita|activada|queda activa|se usan al conectar/i);
    const fields = buildCredentialSections(status()).find((section) => section.key === "openrouter")!.fields;
    expect(fields.map((field) => field.label)).toEqual([
      "Clave para análisis de contenido",
      "Clave para transcripción de reels",
    ]);
    expect(JSON.stringify(buildCredentialSections(status()).find((section) => section.key === "openrouter"))).not.toMatch(/respaldo|competencia/i);
  });

  it("never prints raw key names or anything that looks like a value", () => {
    for (const configured of [[], [...CREDENTIAL_KEYS]] as CredentialKey[][]) {
      for (const section of buildCredentialSections(status(configured))) {
        const everything = [section.description, ...(section.instructions as string[]), ...section.fields.map((field) => field.description ?? "")].join(" ");
        expect(everything).not.toMatch(/[A-Z]{3,}_[A-Z_]{2,}/);
        expect(everything).not.toMatch(/\d{4,}/);
      }
    }
  });

  it("gives every group instructions as a plain string list", () => {
    for (const section of buildCredentialSections(status())) {
      expect(Array.isArray(section.instructions)).toBe(true);
      expect((section.instructions as unknown[]).every((step) => typeof step === "string" && step.length > 10)).toBe(true);
    }
  });
});

describe("parseCredentialStatus", () => {
  const body = (credentials: unknown) => ({ credentials });
  const full = () => Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: false }]));

  it("accepts the documented shape and returns only booleans", () => {
    const parsed = parseCredentialStatus(body({ ...full(), INSTAGRAM_CLIENT_ID: { configured: true } }));
    expect(parsed?.INSTAGRAM_CLIENT_ID).toEqual({ configured: true });
    expect(parsed?.TIKTOK_CLIENT_KEY).toEqual({ configured: false });
    expect(Object.keys(parsed ?? {})).toEqual([...CREDENTIAL_KEYS]);
  });

  it("ignores extra properties and unknown keys: nothing else ever reaches the UI", () => {
    const parsed = parseCredentialStatus(
      body({
        ...full(),
        INSTAGRAM_CLIENT_SECRET: { configured: true, value: "SECRET-LEAK", masked: "••••1234" },
        SOMETHING_ELSE: { configured: true },
        OPENROUTER_API_KEY: { configured: true },
        OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA: { configured: true },
      }),
    );
    expect(parsed?.INSTAGRAM_CLIENT_SECRET).toEqual({ configured: true });
    expect(JSON.stringify(parsed)).not.toContain("SECRET-LEAK");
    expect(JSON.stringify(parsed)).not.toContain("SOMETHING_ELSE");
    expect(Object.keys(parsed ?? {})).toEqual([...CREDENTIAL_KEYS]);
    expect(JSON.stringify(parsed)).not.toContain("1234");
  });

  it.each([
    ["null", null],
    ["a string", "x"],
    ["an array", []],
    ["no credentials", {}],
    ["credentials null", { credentials: null }],
    ["credentials as array", { credentials: [] }],
    ["an error body", { error: "Not found" }],
  ])("rejects %s", (_label, value) => {
    expect(parseCredentialStatus(value)).toBeNull();
  });

  it("rejects the whole payload when one key is missing (a partial answer would invent «No guardada»)", () => {
    for (const key of CREDENTIAL_KEYS) {
      const partial: Record<string, unknown> = full();
      delete partial[key];
      expect(parseCredentialStatus(body(partial))).toBeNull();
    }
  });

  it.each([
    ["a string", "true"],
    ["a number", 1],
    ["null", null],
    ["missing", undefined],
  ])("rejects a configured flag that is %s", (_label, flag) => {
    expect(parseCredentialStatus(body({ ...full(), YOUTUBE_CLIENT_ID: { configured: flag } }))).toBeNull();
    expect(parseCredentialStatus(body({ ...full(), YOUTUBE_CLIENT_ID: flag }))).toBeNull();
  });

  it("does not take keys from the prototype chain", () => {
    const inherited = Object.create({ INSTAGRAM_CLIENT_ID: { configured: true } }) as Record<string, unknown>;
    expect(parseCredentialStatus(body(inherited))).toBeNull();
  });
});

describe("toCredentialValues, markSaved, affectsConnectionProviders", () => {
  it("keeps only known keys with non-blank values, as typed", () => {
    expect(toCredentialValues({ INSTAGRAM_CLIENT_ID: "abc", UNKNOWN: "x", TIKTOK_CLIENT_KEY: "   ", OPENROUTER_API_KEY: "removed", OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA: "removed", OPENROUTER_API_KEY_ANALYSIS: "sk" })).toEqual({
      INSTAGRAM_CLIENT_ID: "abc",
      OPENROUTER_API_KEY_ANALYSIS: "sk",
    });
    expect(toCredentialValues({})).toEqual({});
  });

  it("marks only the saved keys, leaving every other entry as it was", () => {
    const before = status(["TIKTOK_CLIENT_KEY"]);
    const after = markSaved(before, ["INSTAGRAM_CLIENT_ID", "OPENROUTER_API_KEY_ANALYSIS"]);
    expect(after.INSTAGRAM_CLIENT_ID).toEqual({ configured: true });
    expect(after.OPENROUTER_API_KEY_ANALYSIS).toEqual({ configured: true });
    expect(Object.entries(after).filter(([, entry]) => entry.configured).map(([key]) => key)).toEqual([
      "INSTAGRAM_CLIENT_ID",
      "TIKTOK_CLIENT_KEY",
      "OPENROUTER_API_KEY_ANALYSIS",
    ]);
    expect(after.INSTAGRAM_CLIENT_SECRET).toBe(before.INSTAGRAM_CLIENT_SECRET);
    expect(before.INSTAGRAM_CLIENT_ID.configured).toBe(false);
  });

  it("re-reads the social accounts only when an OAuth pair key was saved", () => {
    for (const key of ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"] as const) {
      expect(affectsConnectionProviders([key])).toBe(true);
    }
    for (const key of ["INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID", ...CREDENTIAL_KEYS.filter((candidate) => candidate.startsWith("OPENROUTER"))] as const) {
      expect(affectsConnectionProviders([key])).toBe(false);
    }
    expect(affectsConnectionProviders([])).toBe(false);
    expect(affectsConnectionProviders(["OPENROUTER_API_KEY_ANALYSIS", "TIKTOK_CLIENT_SECRET"])).toBe(true);
  });
});

describe("shouldFocusCredentialsAfterActivation", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";

  it("follows the user to the section when they arrived through the credentials link and a workspace just became active", () => {
    expect(shouldFocusCredentialsAfterActivation(null, A, CREDENTIALS_HREF)).toBe(true);
  });

  it("does nothing on first render, when nothing changed, or when the browser already handled the hash", () => {
    expect(shouldFocusCredentialsAfterActivation(null, null, CREDENTIALS_HREF)).toBe(false);
    expect(shouldFocusCredentialsAfterActivation(A, A, CREDENTIALS_HREF)).toBe(false);
  });

  it("does not steal focus when the user switches workspace or deactivates one", () => {
    expect(shouldFocusCredentialsAfterActivation(A, B, CREDENTIALS_HREF)).toBe(false);
    expect(shouldFocusCredentialsAfterActivation(A, null, CREDENTIALS_HREF)).toBe(false);
  });

  it("only reacts to exactly the credentials hash", () => {
    for (const hash of ["", "#", "#workspace-credentials", "#workspace-credentials-heading2", "#WORKSPACE-CREDENTIALS-HEADING", "?x=1"]) {
      expect(shouldFocusCredentialsAfterActivation(null, A, hash)).toBe(false);
    }
  });
});
