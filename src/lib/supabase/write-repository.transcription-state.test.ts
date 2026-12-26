import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimContentTranscriptionProcessing, setTranscriptionState } from "@/lib/supabase/write-repository";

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
      return Promise.resolve({ data: matches ? { id: row.id, raw_payload: row.raw_payload } : null, error: null });
    },
  };
  return query;
}

const fail = (expected: { status: "pending" | "processing"; updatedAt: string | null }) =>
  setTranscriptionState("content-1", { transcriptionStatus: "failed", transcriptionError: "x", expected });

describe("claim e intentos automaticos", () => {
  beforeEach(() => {
    getSupabaseAdminMock.mockReturnValue({ from: createQuery });
    row = {
      id: "content-1",
      transcription_status: "failed",
      transcription_updated_at: "2026-03-10T00:00:00.000Z",
      raw_payload: { keep: true, transcriptionAttempts: 2 },
    };
  });

  const claim = (updatedAt: string | null, countAttempt?: boolean) => claimContentTranscriptionProcessing("content-1", {
    status: "failed", updatedAt, model: "vendor/model", countAttempt,
  });

  it("desde failed no reclama si otro intento ya movio la fecha", async () => {
    await expect(claim("2026-03-08T00:00:00.000Z", true)).resolves.toBeNull();
    expect(row.transcription_status).toBe("failed");
    expect(row.raw_payload).toEqual({ keep: true, transcriptionAttempts: 2 });
  });

  it("el claim automatico suma un intento antes de gastar; el manual no", async () => {
    await expect(claim("2026-03-10T00:00:00.000Z", true)).resolves.toEqual(expect.any(String));
    expect(row.raw_payload).toEqual({ keep: true, transcriptionAttempts: 3 });

    row.transcription_status = "failed";
    await expect(claim(row.transcription_updated_at as string)).resolves.toEqual(expect.any(String));
    expect(row.raw_payload).toEqual({ keep: true, transcriptionAttempts: 3 });
  });

  it("el exito limpia el contador sin tocar el resto de raw_payload", async () => {
    await setTranscriptionState("content-1", { transcriptionStatus: "ready", automaticAttempts: 0 });

    expect(row.raw_payload).toEqual({ keep: true });
  });
});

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
