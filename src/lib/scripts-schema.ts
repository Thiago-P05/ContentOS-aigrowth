import "server-only";

import { z } from "zod";

const platformSchema = z.enum(["instagram", "tiktok", "youtube", "linkedin"]);
const blockSchema = z.object({
  id: z.string().trim().min(1).max(100),
  type: z.enum(["paragraph", "heading", "bullet", "numbered", "quote"]),
  content: z.string().max(20_000),
});
const imageSchema = z.object({
  id: z.string().trim().min(1).max(100),
  storagePath: z.string().trim().regex(/^scripts\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp|gif)$/).max(300),
  alt: z.string().trim().min(1).max(300),
});

export const scriptInputSchema = z.object({
  title: z.string().max(250).optional(),
  document: z.object({ blocks: z.array(blockSchema).length(1), images: z.array(imageSchema).max(20).default([]) }).optional(),
  status: z.enum(["future", "idea", "drafting", "ready", "created", "edited", "scheduled", "uploaded"]).optional(),
  workflowColumnId: z.uuid().nullable().optional(),
  format: z.string().max(100).nullable().optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  sourceContentItemId: z.uuid().nullable().optional(),
  targetPlatforms: z.array(platformSchema).max(3).optional(),
  targetConnectionIds: z.array(z.uuid()).max(50).optional(),
  creatorKind: z.enum(["manual", "agent"]).optional(),
  creatorName: z.string().max(120).nullable().optional(),
  creatorAgentId: z.string().max(120).nullable().optional(),
}).refine(
  (value) => !value.targetConnectionIds || new Set(value.targetConnectionIds).size === value.targetConnectionIds.length,
  { message: "Las cuentas no pueden repetirse.", path: ["targetConnectionIds"] },
);

export const scriptWorkflowColumnSchema = z.object({
  name: z.string().trim().min(1).max(80).refine((name) => !/^sin\s+estado$/iu.test(name)),
});

const bulkIdsSchema = z
  .array(z.uuid())
  .min(1)
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, { message: "Los ids no pueden repetirse." });

export const scriptBulkRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_workflow_column"),
    ids: bulkIdsSchema,
    workflowColumnId: z.uuid().nullable(),
  }),
  z.object({
    action: z.literal("set_scheduled_at"),
    ids: bulkIdsSchema,
    scheduledAt: z.string().datetime({ offset: true }).nullable(),
  }),
  z.object({
    action: z.literal("append_target_connection"),
    ids: bulkIdsSchema,
    targetConnectionId: z.uuid(),
  }),
  z.object({
    action: z.literal("delete"),
    ids: bulkIdsSchema,
  }),
]);
