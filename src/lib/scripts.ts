import type { Platform } from "@/lib/types";

export type ScriptTargetPlatform = Platform | "linkedin";

export const SCRIPT_STATUSES = [
  "future",
  "idea",
  "drafting",
  "ready",
  "created",
  "edited",
  "scheduled",
  "uploaded",
] as const;

export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];

export const SCRIPT_STATUS_LABELS: Record<ScriptStatus, string> = {
  future: "Futuro",
  idea: "Idea",
  drafting: "Redactando",
  ready: "Listo",
  created: "Creado",
  edited: "Editado",
  scheduled: "Programado",
  uploaded: "Subido",
};

export type ScriptWorkflowColumn = {
  id: string;
  name: string;
  position: number;
  lifecycle: "active" | "archived";
  isDefault: boolean;
  legacyStatus: ScriptStatus | null;
  createdAt: string;
  updatedAt: string;
};

export const SCRIPT_FORMATS = [
  "Reel",
  "Carrusel",
  "Historia",
  "Video y pantalla",
  "POV",
  "Entrevista",
  "Talking head",
  "Texto",
] as const;

export type ScriptBlockType = "paragraph" | "heading" | "bullet" | "numbered" | "quote";

export type ScriptBlock = {
  id: string;
  type: ScriptBlockType;
  content: string;
};

export type ScriptImage = {
  id: string;
  storagePath: string;
  alt: string;
};

export type ScriptDocument = {
  blocks: ScriptBlock[];
  images: ScriptImage[];
};

export function emptyScriptDocument(): ScriptDocument {
  return {
    blocks: [{ id: "block-initial", type: "paragraph", content: "" }],
    images: [],
  };
}

export function normalizeScriptDocument(value: unknown): ScriptDocument {
  if (!value || typeof value !== "object" || !Array.isArray((value as { blocks?: unknown }).blocks)) {
    return emptyScriptDocument();
  }

  const blocks = (value as { blocks: unknown[] }).blocks.flatMap((block, index) => {
    if (!block || typeof block !== "object") return [];
    const candidate = block as Partial<ScriptBlock>;
    if (
      typeof candidate.content !== "string" ||
      !["paragraph", "heading", "bullet", "numbered", "quote"].includes(candidate.type ?? "")
    ) {
      return [];
    }

    return [{
      id: typeof candidate.id === "string" && candidate.id ? candidate.id : `block-${index}`,
      type: candidate.type as ScriptBlockType,
      content: candidate.content,
    }];
  });

  const images = Array.isArray((value as { images?: unknown }).images)
    ? (value as { images: unknown[] }).images.flatMap((image, index) => {
      if (!image || typeof image !== "object") return [];
      const candidate = image as Partial<ScriptImage>;
      if (
        typeof candidate.storagePath !== "string" ||
        !candidate.storagePath.startsWith("scripts/") ||
        candidate.storagePath.length > 300
      ) {
        return [];
      }

      return [{
        id: typeof candidate.id === "string" && candidate.id ? candidate.id : `image-${index}`,
        storagePath: candidate.storagePath,
        alt: typeof candidate.alt === "string" && candidate.alt ? candidate.alt : "Imagen del guion",
      }];
    })
    : [];

  if (blocks.length === 0) {
    return emptyScriptDocument();
  }

  // The editor intentionally has one continuous writing surface. Keep legacy
  // multi-block documents readable by folding their content into that surface.
  return {
    blocks: [{
      id: blocks[0].id,
      type: "paragraph",
      content: blocks.map((block) => block.content).filter(Boolean).join("\n\n"),
    }],
    images,
  };
}

export type ScriptCreatorKind = "manual" | "agent";

export type ScriptInput = {
  title?: string;
  document?: ScriptDocument;
  status?: ScriptStatus;
  workflowColumnId?: string;
  format?: string | null;
  scheduledAt?: string | null;
  sourceContentItemId?: string | null;
  targetPlatforms?: ScriptTargetPlatform[];
  targetConnectionIds?: string[];
  creatorKind?: ScriptCreatorKind;
  creatorName?: string | null;
  creatorAgentId?: string | null;
};
