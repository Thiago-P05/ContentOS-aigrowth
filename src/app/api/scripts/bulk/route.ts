import { NextResponse } from "next/server";
import {
  deleteContentScript,
  getActivePlatformConnections,
  getContentScript,
  updateContentScript,
} from "@/lib/supabase/repository";
import { scriptBulkRequestSchema } from "@/lib/scripts-schema";
import { toContentScriptSummary } from "@/lib/supabase/mappers";
import type { ContentScriptSummary } from "@/lib/types";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BULK_WORKER_LIMIT = 4;

type BulkResult =
  | { id: string; outcome: "updated"; script: ContentScriptSummary }
  | { id: string; outcome: "deleted"; assetCleanup: "not_needed" | "completed" | "failed" }
  | { id: string; outcome: "not_found" }
  | { id: string; outcome: "failed"; code: "update_failed" | "delete_failed"; message: string };

function toSummary(script: { document?: unknown } & ContentScriptSummary): ContentScriptSummary {
  return toContentScriptSummary({
    id: script.id,
    title: script.title,
    status: script.status,
    workflow_column_id: script.workflowColumnId,
    format: script.format,
    scheduled_at: script.scheduledAt,
    content_item_ids: script.sourceContentItemIds ?? [],
    target_platforms: script.targetPlatforms,
    target_connection_ids: script.targetConnectionIds,
    creator_kind: script.creatorKind,
    creator_name: script.creatorName,
    creator_agent_id: script.creatorAgentId,
    created_at: script.createdAt,
    updated_at: script.updatedAt,
  });
}

async function mapWithLimit<T, R>(items: T[], limit: number, mapper: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export async function POST(request: Request) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "scripts-bulk-write",
      rateLimit: { limit: 10, windowSeconds: 60 },
    });

    const parsed = scriptBulkRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new SecurityError(400, "La accion masiva no es valida.");
    }

    const payload = parsed.data;
    const connections = payload.action === "append_target_connection"
      ? await getActivePlatformConnections()
      : [];
    const selectedConnection = payload.action === "append_target_connection"
      ? connections.find((connection) => connection.id === payload.targetConnectionId)
      : null;
    if (payload.action === "append_target_connection" && !selectedConnection) {
      throw new SecurityError(400, "Una o mas cuentas seleccionadas no estan disponibles.");
    }

    const results = await mapWithLimit(payload.ids, BULK_WORKER_LIMIT, async (id): Promise<BulkResult> => {
      try {
        if (payload.action === "delete") {
          const script = await getContentScript(id);
          if (!script) return { id, outcome: "not_found" };
          if (!(await deleteContentScript(id))) return { id, outcome: "not_found" };
          const storagePaths = script.document.images.map((image) => image.storagePath);
          if (storagePaths.length === 0) {
            return { id, outcome: "deleted", assetCleanup: "not_needed" };
          }
          const { error } = await getSupabaseAdmin().storage.from("script-assets").remove(storagePaths);
          return { id, outcome: "deleted", assetCleanup: error ? "failed" : "completed" };
        }

        const current = await getContentScript(id);
        if (!current) return { id, outcome: "not_found" };

        const updated = payload.action === "set_workflow_column"
          ? await updateContentScript(id, { workflowColumnId: payload.workflowColumnId })
          : payload.action === "set_scheduled_at"
            ? await updateContentScript(id, { scheduledAt: payload.scheduledAt })
            : await updateContentScript(id, {
                targetConnectionIds: [...new Set([...current.targetConnectionIds, payload.targetConnectionId])].slice(0, 50),
                targetPlatforms: [...new Set([...current.targetPlatforms, selectedConnection!.platform])].slice(0, 3),
              });

        if (!updated) return { id, outcome: "not_found" };
        return { id, outcome: "updated", script: toSummary(updated) };
      } catch (error) {
        return {
          id,
          outcome: "failed",
          code: payload.action === "delete" ? "delete_failed" : "update_failed",
          message: getPublicErrorMessage(error, payload.action === "delete" ? "No se pudo eliminar el guion." : "No se pudo guardar el guion."),
        };
      }
    });

    return NextResponse.json({ action: payload.action, results });
  } catch (error) {
    logRouteError("api-scripts-bulk", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo aplicar la accion masiva.") },
      { status: getErrorStatus(error) },
    );
  }
}
