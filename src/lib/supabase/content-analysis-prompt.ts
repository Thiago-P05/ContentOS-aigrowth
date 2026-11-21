import { DEFAULT_CONTENT_ANALYSIS_PROMPT } from "@/lib/ai/prompts/base";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const TABLE = "content_analysis_prompt";
const SINGLETON_ID = 1;

type PromptRow = { prompt: string | null };

export type ContentAnalysisPrompt = { prompt: string; isCustomized: boolean };

export class ContentAnalysisPromptStorageUnavailable extends Error {
  constructor() {
    super("La tabla del prompt de analisis no esta disponible. Revisa la migracion y la cache de esquema de Supabase.");
  }
}

function isPromptTableMissing(error: { code: string; message: string }) {
  // PGRST205 refers to the table in this request's URI; 42P01 can also
  // refer to an unrelated relation, so verify the relation name in that case.
  return error.code === "PGRST205" ||
    (error.code === "42P01" &&
      (error.message === `relation "public.${TABLE}" does not exist` ||
        error.message === `relation "${TABLE}" does not exist`));
}

function toPromptConfig(override: string | null): ContentAnalysisPrompt {
  return {
    prompt: override ?? DEFAULT_CONTENT_ANALYSIS_PROMPT,
    isCustomized: override !== null,
  };
}

// Also used by Node CLI scripts; don't import Next's server-only marker here.
export async function getContentAnalysisPrompt(): Promise<ContentAnalysisPrompt> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("prompt")
    .eq("id", SINGLETON_ID)
    .maybeSingle<PromptRow>();

  if (error) {
    if (isPromptTableMissing(error)) return toPromptConfig(null);
    // PostgREST details can contain row data. Keep only the error code.
    throw new Error(`No se pudo leer el prompt de analisis (${error.code || "sin codigo"}).`);
  }

  return toPromptConfig(data?.prompt ?? null);
}

export async function setContentAnalysisPrompt(prompt: string | null): Promise<ContentAnalysisPrompt> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .upsert({ id: SINGLETON_ID, prompt } as never, { onConflict: "id" })
    .select("prompt")
    .single<PromptRow>();

  if (error) {
    if (isPromptTableMissing(error)) throw new ContentAnalysisPromptStorageUnavailable();
    throw new Error(`No se pudo guardar el prompt de analisis (${error.code || "sin codigo"}).`);
  }

  if (!data || data.prompt !== prompt) {
    throw new Error("Supabase no confirmo el guardado del prompt de analisis.");
  }

  return toPromptConfig(data.prompt);
}
