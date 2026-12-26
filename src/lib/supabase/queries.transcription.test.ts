import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchTranscriptionCandidateRows } from "@/lib/supabase/queries";
import type { ContentRow } from "@/lib/supabase/types";

const { getSupabaseAdminMock } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

type QueryCall = {
  table: string;
  filters: Array<(row: ContentRow) => boolean>;
  order: Array<{ column: keyof ContentRow; ascending: boolean }>;
};

const state: { rows: ContentRow[]; calls: QueryCall[] } = {
  rows: [],
  calls: [],
};

function row(id: string, connectionId: string | null, updatedAt: string): ContentRow {
  return {
    id,
    platform: "instagram",
    connection_id: connectionId,
    external_id: id,
    published_at: "2026-03-10T12:00:00.000Z",
    title: id,
    description: null,
    caption: null,
    duration_seconds: 30,
    permalink: null,
    thumbnail_url: null,
    media_url: "https://cdn.test/reel.mp4",
    content_format: null,
    status: "published",
    analysis_status: "pending",
    analysis_input_text: null,
    transcription_status: "pending",
    transcription_model: null,
    transcription_error: null,
    transcription_updated_at: updatedAt,
    raw_payload: { media_product_type: "REELS" },
    created_at: "2026-03-10T12:00:00.000Z",
    updated_at: "2026-03-10T12:00:00.000Z",
  };
}

function createQuery(table: string) {
  const call: QueryCall = { table, filters: [], order: [] };
  state.calls.push(call);

  const execute = (from: number, to: number) => {
    const rows = state.rows
      .filter((candidate) => call.filters.every((filter) => filter(candidate)))
      .sort((left, right) => {
        for (const { column, ascending } of call.order) {
          const compared = String(left[column] ?? "").localeCompare(String(right[column] ?? ""));
          if (compared !== 0) return ascending ? compared : -compared;
        }
        return 0;
      });
    return { data: rows.slice(from, to + 1), error: null };
  };

  const query = {
    select: () => query,
    eq: (column: keyof ContentRow, value: unknown) => {
      call.filters.push((candidate) => candidate[column] === value);
      return query;
    },
    neq: (column: keyof ContentRow, value: unknown) => {
      call.filters.push((candidate) => candidate[column] !== value);
      return query;
    },
    in: (column: keyof ContentRow, values: unknown[]) => {
      call.filters.push((candidate) => values.includes(candidate[column]));
      return query;
    },
    is: (column: keyof ContentRow, value: unknown) => {
      call.filters.push((candidate) => candidate[column] === value);
      return query;
    },
    or: (expression: string) => {
      const match = /^connection_id\.in\.\(([^)]*)\),and\(connection_id\.is\.null,platform\.eq\.instagram\)$/.exec(expression);
      if (!match) throw new Error(`Unexpected or expression: ${expression}`);
      const connectionIds = match[1].split(",");
      call.filters.push((candidate) =>
        candidate.connection_id === null
          ? candidate.platform === "instagram"
          : connectionIds.includes(candidate.connection_id),
      );
      return query;
    },
    order: (column: keyof ContentRow, options?: { ascending?: boolean }) => {
      call.order.push({ column, ascending: options?.ascending !== false });
      return query;
    },
    range: (from: number, to: number) => Promise.resolve(execute(from, to)),
  };

  return query;
}

describe("fetchTranscriptionCandidateRows account filtering", () => {
  beforeEach(() => {
    getSupabaseAdminMock.mockClear();
    state.calls = [];
    state.rows = [
      ...Array.from({ length: 100 }, (_, index) =>
        row(`disabled-${String(index).padStart(3, "0")}`, `disabled-${index}`, "2026-01-01T00:00:00.000Z"),
      ),
      row("legacy-row", null, "2026-02-01T00:00:00.000Z"),
      { ...row("enabled-old", "enabled", "2026-03-01T00:00:00.000Z"), published_at: "2026-01-01T00:00:00.000Z" },
      {
        ...row("historic-not-applicable", "enabled", "2026-03-02T00:00:00.000Z"),
        transcription_status: "not_applicable",
      },
      { ...row("already-ready", "enabled", "2026-03-02T00:00:00.000Z"), transcription_status: "ready" },
      { ...row("hidden", "enabled", "2026-03-02T00:00:00.000Z"), status: "excluded" },
    ];
    getSupabaseAdminMock.mockReturnValue({ from: (table: string) => createQuery(table) });
  });

  it("filtra cuentas habilitadas en la consulta e incluye el historico not_applicable, mas nuevo primero", async () => {
    const rows = await fetchTranscriptionCandidateRows({ connectionIds: ["enabled"], includeLegacy: false });

    expect(rows.map((entry) => entry.id)).toEqual(["historic-not-applicable", "enabled-old"]);
  });

  it("incluye el fallback legacy de Instagram solo cuando esta pedido", async () => {
    const rows = await fetchTranscriptionCandidateRows({ connectionIds: ["enabled"], includeLegacy: true });

    expect(rows.map((entry) => entry.id)).toContain("legacy-row");
    expect(rows.every((entry) => entry.connection_id === null || entry.connection_id === "enabled")).toBe(true);
  });

  it("no consulta la base si no hay cuentas habilitadas ni fallback legacy", async () => {
    const rows = await fetchTranscriptionCandidateRows({
      connectionIds: [],
      includeLegacy: false,
    });

    expect(rows).toEqual([]);
    expect(getSupabaseAdminMock).not.toHaveBeenCalled();
  });
});
