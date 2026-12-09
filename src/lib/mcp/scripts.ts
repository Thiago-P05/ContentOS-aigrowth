import "server-only";

import { emptyScriptDocument, type ScriptInput, type ScriptStatus, type ScriptTargetPlatform } from "@/lib/scripts";
import {
  createContentScript,
  getActivePlatformConnections,
  getContentDetail,
  getContentScript,
  listContentScripts,
  listScriptWorkflowColumns,
  updateContentScript,
} from "@/lib/supabase/repository";
import type { ContentScript } from "@/lib/types";

function toMcpScript(script: ContentScript, includeContent = true) {
  return {
    id: script.id,
    title: script.title,
    content: includeContent
      ? script.document.blocks.map((block) => block.content).filter(Boolean).join("\n\n")
      : script.document.blocks.map((block) => block.content).filter(Boolean).join("\n\n").slice(0, 300),
    status: script.status,
    format: script.format,
    scheduledDate: script.scheduledAt?.slice(0, 10) ?? null,
    targetPlatforms: script.targetPlatforms,
    targetConnectionIds: script.targetConnectionIds,
    sourceContentItemIds: script.sourceContentItemIds ?? [],
    sourceContentItemId: script.sourceContentItemId,
    creator: {
      kind: script.creatorKind,
      name: script.creatorName,
      agentId: script.creatorAgentId,
    },
    createdAt: script.createdAt,
    updatedAt: script.updatedAt,
  };
}

function toScriptDocument(content: string | undefined) {
  if (content === undefined) return undefined;
  return {
    blocks: [{ id: "block-mcp", type: "paragraph" as const, content: content.trim() }],
    images: [],
  };
}

function toScheduledAt(date: string | null | undefined) {
  if (date === undefined) return undefined;
  return date ? `${date}T12:00:00.000Z` : null;
}

async function validateContentItem(contentItemId: string | null | undefined) {
  if (!contentItemId) return;
  if (!(await getContentDetail(contentItemId))) {
    throw new Error("La pieza de Biblioteca asociada no existe.");
  }
}

async function resolveTargetPlatforms(input: {
  targetPlatforms?: ScriptTargetPlatform[];
  targetConnectionIds?: string[];
}, existing?: ContentScript) {
  if (input.targetConnectionIds === undefined) {
    return input.targetPlatforms;
  }

  const connections = await getActivePlatformConnections();
  const selected = connections.filter((connection) => input.targetConnectionIds?.includes(connection.id));
  if (selected.length !== input.targetConnectionIds.length) {
    throw new Error("Una o mas cuentas destino no existen o no estan activas.");
  }

  return [...new Set([...(input.targetPlatforms ?? existing?.targetPlatforms ?? []), ...selected.map((connection) => connection.platform)])];
}

type McpScriptWriteInput = {
  title?: string;
  content?: string;
  status?: ScriptStatus;
  format?: string | null;
  scheduledDate?: string | null;
  targetPlatforms?: ScriptTargetPlatform[];
  targetConnectionIds?: string[];
  sourceContentItemId?: string | null;
  agentName?: string;
};

function toWriteInput(input: McpScriptWriteInput, targetPlatforms: ScriptTargetPlatform[] | undefined): ScriptInput {
  return {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.content !== undefined ? { document: toScriptDocument(input.content) } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.format !== undefined ? { format: input.format } : {}),
    ...(input.scheduledDate !== undefined ? { scheduledAt: toScheduledAt(input.scheduledDate) } : {}),
    ...(targetPlatforms !== undefined ? { targetPlatforms } : {}),
    ...(input.targetConnectionIds !== undefined ? { targetConnectionIds: input.targetConnectionIds } : {}),
    ...(input.sourceContentItemId !== undefined ? { sourceContentItemId: input.sourceContentItemId } : {}),
    ...(input.agentName !== undefined
      ? { creatorKind: "agent", creatorName: input.agentName, creatorAgentId: input.agentName }
      : {}),
  };
}

export async function listMcpScripts(input: { status?: ScriptStatus; limit: number }) {
  const [scripts, columns] = await Promise.all([
    listContentScripts(),
    input.status ? listScriptWorkflowColumns() : Promise.resolve([]),
  ]);
  const columnId = input.status ? columns.find((column) => column.legacyStatus === input.status)?.id : undefined;
  return scripts
    .filter((script) => !input.status || (columnId !== undefined && script.workflowColumnId === columnId))
    .slice(0, input.limit).map((script) => toMcpScript(script, false));
}

export async function getMcpScript(scriptId: string) {
  const script = await getContentScript(scriptId);
  if (!script) throw new Error("El guion solicitado no existe.");
  return { ...toMcpScript(script), workflowColumnId: script.workflowColumnId };
}

export async function listMcpScriptWorkflowColumns() {
  const columns = await listScriptWorkflowColumns();
  return columns.map(({ id, name, legacyStatus }) => ({ id, name, legacyStatus }));
}

export async function createMcpScript(input: McpScriptWriteInput & { agentName: string }) {
  await validateContentItem(input.sourceContentItemId);
  const targetPlatforms = await resolveTargetPlatforms(input);
  const script = await createContentScript({
    title: input.title,
    document: toScriptDocument(input.content) ?? emptyScriptDocument(),
    status: input.status,
    format: input.format,
    scheduledAt: toScheduledAt(input.scheduledDate),
    targetPlatforms,
    targetConnectionIds: input.targetConnectionIds,
    sourceContentItemId: input.sourceContentItemId,
    creatorKind: "agent",
    creatorName: input.agentName,
    creatorAgentId: input.agentName,
  });
  return toMcpScript(script);
}

export async function updateMcpScript(scriptId: string, input: McpScriptWriteInput) {
  const existing = await getContentScript(scriptId);
  if (!existing) {
    throw new Error("El guion solicitado no existe.");
  }

  await validateContentItem(input.sourceContentItemId);
  const targetPlatforms = await resolveTargetPlatforms(input, existing);
  const script = await updateContentScript(scriptId, toWriteInput(input, targetPlatforms));
  if (!script) {
    throw new Error("No se pudo actualizar el guion solicitado.");
  }
  return toMcpScript(script);
}
