import { assertNoError } from "@/lib/supabase/errors";
import type { SupabaseErrorLike } from "@/lib/supabase/types";

/**
 * Requested page size. This is NOT a row cap: PostgREST/Supabase may return
 * fewer rows than requested (Max Rows), so callers advance by the real returned
 * length and stop only on an empty page.
 */
export const SUPABASE_ROWS_PER_PAGE = 1000;

type SupabasePage<T> = {
  data: T[] | null;
  error: SupabaseErrorLike;
};

type PageErrorMapper = (error: SupabaseErrorLike) => Error | null;

export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<SupabasePage<T>>,
  pageSize = SUPABASE_ROWS_PER_PAGE,
  mapError?: PageErrorMapper,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error("pageSize must be a positive integer");
  }

  const rows: T[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);

    const mappedError = mapError?.(error);
    if (mappedError) {
      throw mappedError;
    }

    assertNoError(error);
    const page = data ?? [];

    if (page.length === 0) {
      break;
    }

    rows.push(...page);
    from += page.length;
  }

  return rows;
}
