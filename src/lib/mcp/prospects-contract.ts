import { z } from "zod";

// Transport contract only. prospectsOS revalidates against its authoritative schemas.
const channel = z.enum(["gmail", "whatsapp", "instagram", "linkedin"]);
const account = z.enum(["cuenta-1", "cuenta-2"]);
const month = z.string().regex(/^\d{4}-\d{2}$/).optional();
const text = z.string().max(300).nullable().optional();
const location = z.string().max(120).nullable().optional();
const sortField = z.enum([
  "lodging", "contact", "destination", "noContact", "codeError", "openedAt", "seenAt", "vslAt",
  "agendaAt", "meetingAt", "fup1OpenedAt", "fup1VslAt", "fup1AgendaAt", "fup2OpenedAt",
  "fup2VslAt", "fup2AgendaAt", "invalid", "country", "province", "city", "state",
]);
const editableField = z.enum([...sortField.options, "account"]);

export const prospectsTools = {
  get_dashboard_overview: {
    description: "Obtiene metricas y alertas de prospectsOS para un mes.",
    readOnly: true,
    schema: z.object({ month }).strict(),
  },
  get_geography_overview: {
    description: "Obtiene metricas de prospectsOS por pais, provincia y ciudad.",
    readOnly: true,
    schema: z.object({ month }).strict(),
  },
  list_leads: {
    description: "Lista leads de prospectsOS con filtros permitidos y paginacion.",
    readOnly: true,
    schema: z.object({
      channel, account, month,
      page: z.number().int().min(1).max(10000).optional(),
      pageSize: z.number().int().min(1).max(50).optional(),
      search: z.string().max(300).optional(),
      state: z.string().max(120).optional(),
      country: z.string().max(120).optional(),
      province: z.string().max(120).optional(),
      city: z.string().max(120).optional(),
      noContact: z.boolean().optional(), invalid: z.boolean().optional(),
      sortBy: sortField.optional(), sortDirection: z.enum(["asc", "desc"]).optional(),
    }).strict(),
  },
  get_lead: {
    description: "Obtiene un lead de prospectsOS, sus notas e historial.",
    readOnly: true,
    schema: z.object({ channel, leadId: z.uuid() }).strict(),
  },
  create_lead: {
    description: "Crea un lead en prospectsOS. Requiere operationId unico; conserva ese ID al reintentar la misma operacion.",
    readOnly: false,
    schema: z.object({
      operationId: z.uuid(), channel, account,
      lodgingName: text, lodgingType: text, contactName: text, destination: text,
      country: location, province: location, city: location,
      openedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    }).strict().refine((input) => Boolean(input.lodgingName?.trim() || input.contactName?.trim() || input.destination?.trim()),
      "Completa al menos alojamiento, contacto o destino."),
  },
  update_lead: {
    description: "Actualiza un campo permitido de prospectsOS. Para field account, usa los slugs cuenta-1 o cuenta-2 como value. Requiere operationId; no permite eliminacion ni edicion masiva.",
    readOnly: false,
    schema: z.object({ operationId: z.uuid(), channel, leadId: z.uuid(), field: editableField, value: z.string().max(5000) }).strict(),
  },
  add_lead_note: {
    description: "Agrega una nota a un lead de prospectsOS. Requiere operationId para evitar duplicados.",
    readOnly: false,
    schema: z.object({ operationId: z.uuid(), channel, leadId: z.uuid(), note: z.string().trim().min(1).max(5000) }).strict(),
  },
} as const;

export type ProspectsAction = keyof typeof prospectsTools;
