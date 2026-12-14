import "server-only";

import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { writeMcpAuditEvent } from "@/lib/mcp/audit";
import type { McpAuthContext } from "@/lib/mcp/auth";
import {
  getMcpBusinessBrief,
  getMcpContentDetail,
  getMcpPerformanceOverview,
  getMcpScriptContext,
  getMcpThumbnail,
  getMcpTranscript,
  listMcpConnections,
  searchMcpContent,
} from "@/lib/mcp/content";
import { createMcpScript, getMcpScript, listMcpScripts, listMcpScriptWorkflowColumns, updateMcpScript } from "@/lib/mcp/scripts";
import { SCRIPT_STATUSES } from "@/lib/scripts";
import { listTranscriptLinks, proposeTranscriptLink } from "@/lib/transcript-links";
import { CONTENTOS_VERSION } from "@/lib/version";
import { registerProspectsTools } from "@/lib/mcp/prospects";

const platformSchema = z.enum(["instagram", "tiktok", "youtube"]);
const platformFilterSchema = z.union([platformSchema, z.literal("all")]);
const dashboardRangeSchema = z.enum(["day", "week", "month", "quarter", "year", "all", "last30", "last60", "last90"]);
const scriptStatusSchema = z.enum(SCRIPT_STATUSES);
const scriptTargetPlatformSchema = z.enum(["instagram", "tiktok", "youtube"]);
const scriptDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe usar el formato YYYY-MM-DD.");

function toolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  };
}

function toolError() {
  const message = "No se pudo completar la consulta.";
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

async function runTool<T>(
  auth: McpAuthContext,
  toolName: string,
  connectionId: string | undefined,
  execute: () => Promise<T>,
  resultCount: (value: T) => number | null = () => null,
) {
  const startedAt = Date.now();

  try {
    const value = await execute();
    await writeMcpAuditEvent({
      userId: auth.userId,
      clientId: auth.clientId,
      toolName,
      connectionId,
      resultCount: resultCount(value),
      durationMs: Date.now() - startedAt,
      status: "success",
    });
    return toolResult(value);
  } catch {
    await writeMcpAuditEvent({
      userId: auth.userId,
      clientId: auth.clientId,
      toolName,
      connectionId,
      durationMs: Date.now() - startedAt,
      status: "error",
    });
    return toolError();
  }
}

async function runThumbnailTool(auth: McpAuthContext, contentId: string) {
  const startedAt = Date.now();

  try {
    const thumbnail = await getMcpThumbnail(contentId);
    await writeMcpAuditEvent({
      userId: auth.userId,
      clientId: auth.clientId,
      toolName: "get_content_thumbnail",
      durationMs: Date.now() - startedAt,
      status: "success",
    });

    return {
      content: [
        { type: "image" as const, data: thumbnail.data, mimeType: thumbnail.mimeType },
        {
          type: "text" as const,
          text: JSON.stringify({ contentId: thumbnail.contentId }),
        },
      ],
    };
  } catch {
    await writeMcpAuditEvent({
      userId: auth.userId,
      clientId: auth.clientId,
      toolName: "get_content_thumbnail",
      durationMs: Date.now() - startedAt,
      status: "error",
    });
    return toolError();
  }
}

export function createContentMcpServer(auth: McpAuthContext, codeMode = false) {
  const server = new McpServer({ name: "contentos", version: CONTENTOS_VERSION });
  const operations: Array<{
    name: string;
    description: string;
    schema: z.ZodObject<z.ZodRawShape>;
    readOnly: boolean;
    run: (input: unknown) => Promise<CallToolResult>;
  }> = [];

  function register<S extends z.ZodRawShape>(
    name: string,
    config: { title: string; description: string; inputSchema: S; annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean } },
    run: (input: z.output<z.ZodObject<S>>) => Promise<CallToolResult>,
  ) {
    const schema = z.object(config.inputSchema);
    const safeRun = async (input: z.output<z.ZodObject<S>>) => {
      try {
        return await run(input);
      } catch {
        return toolError();
      }
    };
    operations.push({
      name, description: config.description, schema,
      readOnly: config.annotations.readOnlyHint,
      run: (input) => safeRun(schema.parse(input)),
    });
    if (!codeMode) server.registerTool(name, { ...config, inputSchema: schema }, safeRun);
  }

  register(
    "list_connections",
    {
      title: "List content accounts",
      description: "Lista las cuentas de redes sociales activas disponibles para consultar.",
      inputSchema: { platform: platformFilterSchema.optional().default("all") },
      annotations: { readOnlyHint: true },
    },
    ({ platform }) => runTool(auth, "list_connections", undefined, () => listMcpConnections(platform), (value) => value.length),
  );

  register(
    "list_scripts",
    {
      title: "List scripts",
      description: "Lista guiones existentes para que un agente pueda identificar cual editar.",
      inputSchema: {
        status: scriptStatusSchema.optional(),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => runTool(auth, "list_scripts", undefined, () => listMcpScripts(input), (value) => value.length),
  );

  register(
    "create_script",
    {
      title: "Create script",
      description: "Crea un guion editable y lo atribuye al agente que lo genero. Puede incluir destinos, cuentas, fecha, formato y una pieza publicada asociada; el vínculo se agrega sin quitar otros vínculos del guion.",
      inputSchema: {
        agentName: z.string().trim().min(2).max(120),
        title: z.string().trim().min(1).max(250).optional(),
        content: z.string().max(20_000).optional(),
        status: scriptStatusSchema.optional(),
        format: z.string().trim().max(100).nullable().optional(),
        scheduledDate: scriptDateSchema.nullable().optional(),
        targetPlatforms: z.array(scriptTargetPlatformSchema).max(4).optional(),
        targetConnectionIds: z.array(z.string().uuid()).max(50).optional(),
        sourceContentItemId: z.string().uuid().nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input) => runTool(auth, "create_script", undefined, () => createMcpScript(input), () => 1),
  );

  register(
    "update_script",
    {
      title: "Update script",
      description: "Edita los campos proporcionados de un guion existente. Omite los campos que no quieras modificar. Si se proporciona content, reemplaza el documento completo, incluidos bloques e imagenes. sourceContentItemId agrega un vínculo sin borrar los demás; null solo desvincula cuando el guion tiene exactamente una pieza.",
      inputSchema: {
        scriptId: z.string().uuid(),
        agentName: z.string().trim().min(2).max(120).optional(),
        title: z.string().trim().min(1).max(250).optional(),
        content: z.string().max(20_000).optional(),
        status: scriptStatusSchema.optional(),
        format: z.string().trim().max(100).nullable().optional(),
        scheduledDate: scriptDateSchema.nullable().optional(),
        targetPlatforms: z.array(scriptTargetPlatformSchema).max(4).optional(),
        targetConnectionIds: z.array(z.string().uuid()).max(50).optional(),
        sourceContentItemId: z.string().uuid().nullable().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ scriptId, ...input }) => runTool(auth, "update_script", undefined, () => updateMcpScript(scriptId, input), () => 1),
  );

  register(
    "get_business_brief",
    {
      title: "Get business brief",
      description: "Obtiene el brief de negocio, audiencia, tono y CTA de una cuenta.",
      inputSchema: { connectionId: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ connectionId }) => runTool(auth, "get_business_brief", connectionId, () => getMcpBusinessBrief(connectionId)),
  );

  register(
    "search_content",
    {
      title: "Search analyzed content",
      description: "Busca contenido propio por texto, plataforma, cuenta o fecha y devuelve metricas y analisis resumidos.",
      inputSchema: {
        query: z.string().trim().min(1).max(200).optional(),
        platform: platformFilterSchema.optional().default("all"),
        connectionId: z.string().uuid().optional(),
        publishedAfter: z.string().datetime().optional(),
        limit: z.number().int().min(1).max(30).optional().default(12),
        sort: z.enum(["recent", "views"]).optional().default("recent"),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => runTool(auth, "search_content", input.connectionId, () => searchMcpContent(input), (value) => value.length),
  );

  register(
    "get_content_detail",
    {
      title: "Get content detail",
      description: "Obtiene metricas historicas y analisis de una pieza de contenido ya identificada.",
      inputSchema: { contentId: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ contentId }) => runTool(auth, "get_content_detail", undefined, () => getMcpContentDetail(contentId)),
  );

  register(
    "get_content_transcript",
    {
      title: "Get content transcript",
      description: "Obtiene una parte paginada de la transcripcion de una pieza de contenido.",
      inputSchema: {
        contentId: z.string().uuid(),
        offset: z.number().int().min(0).optional().default(0),
        limit: z.number().int().min(1).max(10000).optional().default(5000),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => runTool(auth, "get_content_transcript", undefined, () => getMcpTranscript(input)),
  );

  register(
    "get_content_thumbnail",
    {
      title: "Get content thumbnail",
      description: "Obtiene la miniatura publica de una pieza de contenido como imagen para analizarla visualmente.",
      inputSchema: { contentId: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ contentId }) => runThumbnailTool(auth, contentId),
  );

  register(
    "get_performance_overview",
    {
      title: "Get performance overview",
      description: "Obtiene totales y evolucion de rendimiento real para una cuenta o plataforma.",
      inputSchema: {
        range: dashboardRangeSchema.optional().default("month"),
        platform: platformFilterSchema.optional().default("all"),
        connectionId: z.string().uuid().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => runTool(auth, "get_performance_overview", input.connectionId, () => getMcpPerformanceOverview(input)),
  );

  register(
    "get_script_context",
    {
      title: "Get script context",
      description: "Prepara brief, referencias de contenido, metricas, analisis y extractos de transcripciones para crear un guion basado en datos reales.",
      inputSchema: {
        topic: z.string().trim().min(2).max(200),
        platform: platformSchema,
        connectionId: z.string().uuid(),
        objective: z.string().trim().min(2).max(200).optional(),
        format: z.string().trim().min(2).max(80).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => runTool(auth, "get_script_context", input.connectionId, () => getMcpScriptContext(input), (value) => value.references.length),
  );

  register(
    "get_script",
    {
      title: "Get script",
      description: "Obtiene el detalle y contenido completo de un guion existente.",
      inputSchema: { scriptId: z.string().uuid() },
      annotations: { readOnlyHint: true },
    },
    ({ scriptId }) => runTool(auth, "get_script", undefined, () => getMcpScript(scriptId)),
  );

  register(
    "list_script_workflow_columns",
    {
      title: "List script workflow columns",
      description: "Lista las columnas activas del flujo de guiones.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => runTool(auth, "list_script_workflow_columns", undefined, () => listMcpScriptWorkflowColumns(), (value) => value.length),
  );

  register("find_related_content", {
    title: "Buscar publicaciones equivalentes",
    description: "Busca candidatos de otras plataformas. No confirmes equivalencia solo por fecha y duración.",
    inputSchema: { contentId: z.string().uuid(), limit: z.number().int().min(1).max(20).default(8) },
    annotations: { readOnlyHint: true },
  }, input => runTool(auth, "find_related_content", undefined, async () =>
    (await import("./comparison")).findRelatedContent(input)));

  register("get_content_comparison", {
    title: "Comparar publicaciones",
    description: "Compara fecha, duración y textos. Para la cuarta señal, inspecciona get_content_thumbnail o get_video_frames por ID y contrasta el audio con get_content_transcript. No adivines si falta evidencia.",
    inputSchema: { contentIds: z.array(z.string().uuid()).min(2).max(6) },
    annotations: { readOnlyHint: true },
  }, input => runTool(auth, "get_content_comparison", undefined, async () =>
    (await import("./comparison")).getContentComparison(input)));

  register("get_video_frames", {
    title: "Ver fotogramas",
    description: "Devuelve fotogramas reales si el archivo es accesible. Si falla, usa get_content_thumbnail; una portada no prueba igualdad del audio.",
    inputSchema: { contentId: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ contentId }) => {
    const started = Date.now();
    let success = false;
    try {
      const frames = await (await import("./video-frames")).getVideoFrames(contentId);
      success = frames.length > 0;
      return success ? { content: frames } : toolError();
    } catch {
      return toolError();
    } finally {
      await writeMcpAuditEvent({ userId: auth.userId, clientId: auth.clientId, toolName: "get_video_frames",
        durationMs: Date.now() - started, status: success ? "success" : "error" });
    }
  });

  const pair = { sourceId: z.string().uuid(), targetId: z.string().uuid() };
  const evidence = z.string().trim().min(1).max(160);
  const proposal = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  register("link_transcript", {
    title: "Proponer vínculo de transcripción",
    description: "Solo propone. sourceId tiene el texto original; targetId lo reutilizaría. Documenta las cuatro señales, explicita dudas y no inventes evidencia. Requiere aprobación manual en Biblioteca → Vínculos.",
    inputSchema: { ...pair, duration: evidence, publicationDate: evidence, text: evidence, visual: evidence },
    annotations: proposal,
  }, input => runTool(auth, "link_transcript", undefined, () => proposeTranscriptLink(auth, {
    sourceId: input.sourceId, targetId: input.targetId, action: "link",
    reason: ["Duración: " + input.duration, "Fecha: " + input.publicationDate,
      "Texto: " + input.text, "Visual: " + input.visual].join("\n"),
  })));
  register("unlink_transcript", {
    title: "Proponer desvinculación",
    description: "Solo solicita desvincular un destino. Requiere aprobación en ContentOS y no borra el original.",
    inputSchema: { ...pair, reason: z.string().trim().min(1).max(500) },
    annotations: proposal,
  }, input => runTool(auth, "unlink_transcript", undefined, () => proposeTranscriptLink(auth, { ...input, action: "unlink" })));
  register("list_transcript_links", {
    title: "Consultar vínculos y propuestas",
    description: "Lista por separado los vínculos activos y las propuestas pendientes de aprobación del propietario.",
    inputSchema: { limit: z.number().int().min(1).max(50).default(25), offset: z.number().int().min(0).max(100000).default(0) },
    annotations: { readOnlyHint: true },
  }, input => runTool(auth, "list_transcript_links", undefined, () => listTranscriptLinks(auth.userId, input.limit, input.offset)));

  if (!codeMode) {
    registerProspectsTools(server, auth);
  } else {
    // Image and delegated operations are intentionally excluded from composition.
    const allowed = operations.filter((op) => op.name !== "get_content_thumbnail" && op.name !== "get_video_frames");
    server.registerTool("search", {
      description: "Catálogo filtrado de operaciones y esquemas; inspirado en Code Mode, sin ejecución de código.",
      inputSchema: z.object({ query: z.string().trim().max(100).optional() }).strict(),
      annotations: { readOnlyHint: true },
    }, async ({ query }) => toolResult(allowed
      .filter((op) => !query || `${op.name} ${op.description}`.toLowerCase().includes(query.toLowerCase()))
      .map((op) => ({ name: op.name, description: op.description, readOnly: op.readOnly, inputSchema: z.toJSONSchema(op.schema.strict(), { io: "input" }) }))));

    server.registerTool("execute", {
      description: "Composición JSON declarativa inspirada en Code Mode: hasta 6 lecturas o una sola escritura; nunca ejecuta JavaScript.",
      inputSchema: z.object({
        steps: z.array(z.object({ operation: z.string().min(1).max(100), input: z.record(z.string(), z.unknown()) }).strict()).min(1).max(6),
      }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    }, async ({ steps }) => {
      if (Buffer.byteLength(JSON.stringify(steps)) > 48 * 1024) return toolError();
      const prepared = steps.map((step) => {
        const op = allowed.find((candidate) => candidate.name === step.operation);
        const parsed = op?.schema.strict().safeParse(step.input);
        return op && parsed?.success ? { op, input: parsed.data } : null;
      });
      if (prepared.some((item) => !item) ||
          (steps.length !== 1 && prepared.some((item) => !item?.op.readOnly))) return toolError();
      const results: Array<{ operation: string; result: CallToolResult }> = [];
      for (const [index, item] of prepared.entries()) {
        if (!item) return toolError();
        const result = await item.op.run(item.input);
        const candidate = [...results, { operation: item.op.name, result }];
        const tooLarge = Buffer.byteLength(JSON.stringify(toolResult(candidate))) > 256 * 1024;
        if (tooLarge || result.isError) {
          if (!tooLarge) results.push({ operation: item.op.name, result });
          const failure = {
            reason: tooLarge ? "output_limit" : "step_failed",
            failedStep: index,
            operation: item.op.name,
            sideEffects: item.op.readOnly ? "none" : result.isError ? "possible" : "confirmed",
            message: item.op.readOnly
              ? "La ejecución se detuvo; no se ejecutaron los pasos restantes."
              : "La escritura pudo haberse aplicado. Verifica su estado antes de intentar de nuevo.",
            results,
            omittedResults: tooLarge ? 1 : 0,
          };
          let response = { ...toolResult(failure), isError: true };
          while (Buffer.byteLength(JSON.stringify(response)) > 256 * 1024 && results.length > 0) {
            results.pop();
            failure.omittedResults++;
            response = { ...toolResult(failure), isError: true };
          }
          return response;
        }
        results.push({ operation: item.op.name, result });
      }
      return toolResult(results);
    });
  }
  return server;
}
