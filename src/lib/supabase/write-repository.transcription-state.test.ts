import { beforeEach, describe, expect, it, vi } from "vitest";
import { setTranscriptionState } from "@/lib/supabase/write-repository";

const { getSupabaseAdminMock } = vi.hoisted(() => ({ getSupabaseAdminMock: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: getSupabaseAdminMock }));

let row: Record<string, unknown>;

/** Applies the query filters to a single stored row, as the database would. */
function createQuery() {
  const filters: Array<[string, unknown]> = [];
  let payload: Record<string, unknown> = {};
  const filter = (column: string, value: unknown) => {
    filters.push([column, value]);
    return query;
  };
  const query = {
    update: (value: Record<string, unknown>) => {
      payload = value;
      return query;
    },
    eq: filter,
    is: filter,
    select: () => query,
    maybeSingle: () => {
      const matches = filters.every(([column, value]) => row[column] === value);
      if (matches) Object.assign(row, payload);
      return Promise.resolve({ data: matches ? { id: row.id } : null, error: null });
    },
  };
  return query;
}

const fail = (expected: { status: "pending" | "processing"; updatedAt: string | null }) =>
  setTranscriptionState("content-1", { transcriptionStatus: "failed", transcriptionError: "x", expected });

describe("setTranscriptionState con estado esperado", () => {
  beforeEach(() => {
    getSupabaseAdminMock.mockReturnValue({ from: createQuery });
  });

  it.each(["processing", "ready"])("no pisa una fila que otro worker dejo en %s", async (status) => {
    row = { id: "content-1", transcription_status: status, transcription_updated_at: "2026-03-10T00:00:00.000Z" };

    await expect(fail({ status: "pending", updatedAt: null })).resolves.toBe(false);
    expect(row.transcription_status).toBe(status);
  });

  it("no pisa un lease vencido que otro worker volvio a tomar", async () => {
    row = { id: "content-1", transcription_status: "processing", transcription_updated_at: "nuevo" };

    await expect(fail({ status: "processing", updatedAt: "viejo" })).resolves.toBe(false);
    expect(row.transcription_status).toBe("processing");
  });

  it("escribe cuando la fila sigue como se leyo", async () => {
    row = { id: "content-1", transcription_status: "pending", transcription_updated_at: null };

    await expect(fail({ status: "pending", updatedAt: null })).resolves.toBe(true);
    expect(row.transcription_status).toBe("failed");
  });
});
