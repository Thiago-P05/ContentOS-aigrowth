/**
 * Pure model for the credentials section of a workspace: which fields exist, how
 * they are labelled and grouped, what each group honestly says it does, and how
 * the status the API returns is validated and updated. No React, no network and
 * no `server-only`: it only imports the shared key list.
 *
 * Rules that run through everything here:
 *  - The API only ever says `configured: true|false` per key. No stored value, not
 *    even a masked or fallback one, exists on the client, so none can be shown.
 *  - A status that cannot be read is an error, never «No guardada».
 *  - The copy never promises more than what is deployed: OAuth pairs are used when
 *    connecting accounts, the manual Instagram token/ID and the OpenRouter keys are
 *    stored but not consumed yet.
 */

import type { WorkspaceCredentialField, WorkspaceCredentialSection } from "@/components/workspaces/workspace-credentials-form";
import {
  CREDENTIAL_KEYS,
  isCredentialKey,
  type CredentialKey,
  type CredentialStatus,
  type CredentialValues,
} from "@/lib/workspace-credential-types";

/** The section heading is the in-page target of the navigation links (it takes focus: `tabIndex={-1}`). */
export const CREDENTIALS_SECTION_ID = "workspace-credentials";
export const CREDENTIALS_HEADING_ID = "workspace-credentials-heading";
export const CREDENTIALS_HREF = `#${CREDENTIALS_HEADING_ID}`;

/**
 * The legacy dashboard links here (`/workspaces#workspace-credentials-heading`). Without an active
 * workspace the section does not exist yet, so the hash points at nothing until the user creates or
 * enters one. When that happens, and the hash is still the credentials one, focus should follow the
 * user to the section they came for. Never true on first render (nothing changed) and never when
 * the active workspace was already there: then the browser has already handled the hash.
 */
export function shouldFocusCredentialsAfterActivation(
  previousActiveId: string | null,
  activeId: string | null,
  hash: string,
): boolean {
  return previousActiveId === null && activeId !== null && hash === CREDENTIALS_HREF;
}

/** One label per key. A `Record` so adding a key to `CREDENTIAL_KEYS` fails the typecheck until it has one. */
export const CREDENTIAL_LABELS: Record<CredentialKey, string> = {
  INSTAGRAM_CLIENT_ID: "Client ID de Instagram",
  INSTAGRAM_CLIENT_SECRET: "Client secret de Instagram",
  INSTAGRAM_ACCESS_TOKEN: "Token de acceso manual de Instagram",
  INSTAGRAM_USER_ID: "ID de usuario de Instagram",
  TIKTOK_CLIENT_KEY: "Client key de TikTok",
  TIKTOK_CLIENT_SECRET: "Client secret de TikTok",
  YOUTUBE_CLIENT_ID: "Client ID de YouTube",
  YOUTUBE_CLIENT_SECRET: "Client secret de YouTube",
  OPENROUTER_API_KEY_ANALYSIS: "Clave para análisis de contenido",
  OPENROUTER_API_KEY_TRANSCRIPTION: "Clave para transcripción de reels",
  OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA: "Clave para análisis de competencia",
  OPENROUTER_API_KEY: "Clave general (respaldo)",
};

export type CredentialGroupId = "instagram" | "tiktok" | "youtube" | "openrouter";

type GroupConfig = {
  id: CredentialGroupId;
  label: string;
  /** The OAuth app pair `[id, secret]`. Only the three social providers have one. */
  pair?: readonly [CredentialKey, CredentialKey];
  keys: readonly CredentialKey[];
  fieldDescriptions?: Partial<Record<CredentialKey, string>>;
  instructions: readonly string[];
};

const NOT_CONNECTING_YET = "Se guarda, pero todavía no conecta ninguna cuenta.";

export const CREDENTIAL_GROUPS: readonly GroupConfig[] = [
  {
    id: "instagram",
    label: "Instagram",
    pair: ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"],
    keys: ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID"],
    fieldDescriptions: { INSTAGRAM_ACCESS_TOKEN: NOT_CONNECTING_YET, INSTAGRAM_USER_ID: NOT_CONNECTING_YET },
    instructions: [
      "Copiá el Client ID y el Client secret de tu app de Meta. Van los dos juntos.",
      "Pegalos acá y guardá. Se usan como pareja al conectar cuentas de Instagram de este espacio de trabajo.",
      "El token de acceso manual y el ID de usuario se guardan, pero por ahora no conectan ninguna cuenta.",
    ],
  },
  {
    id: "tiktok",
    label: "TikTok",
    pair: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    keys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    instructions: [
      "Copiá la Client key y el Client secret de tu app de TikTok for Developers. Van las dos juntas.",
      "Pegalas acá y guardá. Se usan como pareja al conectar cuentas de TikTok de este espacio de trabajo.",
    ],
  },
  {
    id: "youtube",
    label: "YouTube",
    pair: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
    keys: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
    instructions: [
      "Copiá el Client ID y el Client secret de tus credenciales OAuth de Google Cloud. Van los dos juntos.",
      "Pegalos acá y guardá. Se usan como pareja al conectar cuentas de YouTube de este espacio de trabajo.",
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    keys: [
      "OPENROUTER_API_KEY_ANALYSIS",
      "OPENROUTER_API_KEY_TRANSCRIPTION",
      "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA",
      "OPENROUTER_API_KEY",
    ],
    fieldDescriptions: {
      OPENROUTER_API_KEY: "Respaldo general. Es independiente: no se comparte con las claves de arriba.",
    },
    instructions: [
      "Creá las claves desde tu cuenta de OpenRouter: una por cada uso.",
      "Pegá cada una en su campo. La clave general es independiente de las otras tres.",
      "Por ahora los agentes actuales no usan estas claves.",
    ],
  },
];

// ---------------------------------------------------------------------------
// Group copy
// ---------------------------------------------------------------------------

export type PairState = "complete" | "incomplete" | "none";

/** How much of a group's OAuth app pair is stored. A pair is only usable when both halves are. */
export function oauthPairState(status: CredentialStatus, pair: readonly [CredentialKey, CredentialKey]): PairState {
  const stored = pair.filter((key) => status[key].configured).length;
  return stored === 2 ? "complete" : stored === 1 ? "incomplete" : "none";
}

/**
 * The sentence under a group heading. For the OAuth groups it states, from the stored flags only,
 * what applies when connecting accounts, exactly as the backend resolves it (`workspace-oauth.ts`):
 *  - complete: the workspace's own pair;
 *  - none: the installation's configuration, if it has one;
 *  - incomplete: no app at all. A half pair is neither used nor completed from the installation, so
 *    connecting that provider is unavailable until both halves are stored.
 * It never says which values the installation has (nothing about them reaches the browser) and
 * never mixes halves of the two.
 */
export function describeGroup(group: GroupConfig, status: CredentialStatus): string {
  if (!group.pair) {
    return "Se guardan cifradas. Por ahora los agentes actuales no las usan: guardarlas no activa ni valida nada.";
  }
  const [idKey, secretKey] = group.pair;
  const state = oauthPairState(status, group.pair);
  if (state === "complete") {
    return `Este espacio de trabajo tiene su propia pareja de ${CREDENTIAL_LABELS[idKey]} y ${CREDENTIAL_LABELS[secretKey]}. Se usa al conectar cuentas de ${group.label}; no se mezcla con la de la instalación.`;
  }
  if (state === "incomplete") {
    const missing = group.pair.filter((key) => !status[key].configured).map((key) => CREDENTIAL_LABELS[key]);
    return `Falta cargar: ${missing.join(", ")}. Hasta completar la pareja no se pueden conectar cuentas de ${group.label} en este espacio de trabajo: no se usa ninguno de los dos ni se completa con la configuración de la instalación.`;
  }
  return `Sin pareja propia. Al conectar cuentas de ${group.label} se usa la configuración de la instalación, si está disponible. Si cargás una pareja propia, completá los dos campos.`;
}

/** The groups and fields for the form, with `configured` taken from the validated status. */
export function buildCredentialSections(status: CredentialStatus): WorkspaceCredentialSection[] {
  return CREDENTIAL_GROUPS.map((group) => ({
    key: group.id,
    label: group.label,
    description: describeGroup(group, status),
    instructions: [...group.instructions],
    fields: group.keys.map((key): WorkspaceCredentialField => {
      const description = group.fieldDescriptions?.[key];
      return { key, label: CREDENTIAL_LABELS[key], configured: status[key].configured, ...(description ? { description } : {}) };
    }),
  }));
}

// ---------------------------------------------------------------------------
// API payload: GET /api/workspaces/{id}/credentials
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strict parser. Every known key must be present with a real boolean `configured`, otherwise the
 * whole payload is rejected: a partial answer would turn missing keys into a false «No guardada».
 * Unknown keys and any extra property are ignored, never read, never rendered.
 */
export function parseCredentialStatus(body: unknown): CredentialStatus | null {
  if (!isRecord(body) || !isRecord(body.credentials)) return null;
  const credentials = body.credentials;
  const status = {} as CredentialStatus;
  for (const key of CREDENTIAL_KEYS) {
    const entry = Object.hasOwn(credentials, key) ? credentials[key] : undefined;
    if (!isRecord(entry) || typeof entry.configured !== "boolean") return null;
    status[key] = { configured: entry.configured };
  }
  return status;
}

/** What `onSave` hands over, reduced to known keys with non-blank values (the shape the PATCH accepts). */
export function toCredentialValues(values: Readonly<Record<string, string>>): CredentialValues {
  const result: CredentialValues = {};
  for (const [key, value] of Object.entries(values)) {
    if (isCredentialKey(key) && typeof value === "string" && value.trim()) result[key] = value;
  }
  return result;
}

/** After a 204: only the saved keys become configured. Everything else keeps its reference and value. */
export function markSaved(status: CredentialStatus, keys: readonly CredentialKey[]): CredentialStatus {
  const next = { ...status };
  for (const key of keys) next[key] = { configured: true };
  return next;
}

const OAUTH_PAIR_KEYS: ReadonlySet<CredentialKey> = new Set(
  CREDENTIAL_GROUPS.flatMap((group) => group.pair ?? []),
);

/**
 * Whether saving these keys can change what the social accounts section offers (its providers
 * depend on the OAuth pairs). The manual Instagram token/ID and the OpenRouter keys cannot.
 * This only decides whether to RE-READ that section; it never assumes the answer.
 */
export function affectsConnectionProviders(keys: readonly CredentialKey[]): boolean {
  return keys.some((key) => OAUTH_PAIR_KEYS.has(key));
}
