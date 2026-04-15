import type { SupabaseErrorLike } from "@/lib/supabase/types";

export const DATABASE_SETUP_ISSUE =
  "Falta correr supabase/migrations/20260326_init.sql, 20260328_oauth_connections.sql, 20260330_phase2_performance.sql, 20260403_platform_metric_expansion.sql, 20260403_spark_agent_type.sql y 20260404_connection_briefs_and_strategic_analysis.sql en el proyecto de Supabase configurado.";

export function isSchemaSetupErrorMessage(message: string) {
  return (
    message.includes("Could not find the table") ||
    message.includes("schema cache") ||
    message.includes("relation") ||
    message.includes("does not exist") ||
    message.includes("column")
  );
}

export function isSchemaSetupError(error: SupabaseErrorLike) {
  if (!error) {
    return false;
  }

  return error.code === "PGRST205" || isSchemaSetupErrorMessage(error.message);
}

export function isRecoverableSetupError(error: unknown) {
  return (
    error instanceof Error &&
    (error.message === DATABASE_SETUP_ISSUE || isSchemaSetupErrorMessage(error.message))
  );
}

export function assertNoError(error: SupabaseErrorLike) {
  if (error) {
    if (isSchemaSetupError(error)) {
      throw new Error(DATABASE_SETUP_ISSUE);
    }

    throw new Error(error.message);
  }
}
