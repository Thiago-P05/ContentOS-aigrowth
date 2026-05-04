import { describe, expect, it, vi } from "vitest";
import type { AgentMessageRow } from "@/lib/supabase/types";

const state = vi.hoisted(() => ({
  orderCalls: [] as Array<{ column: string; ascending: boolean }>,
  limitCalls: [] as number[],
}));

const ascendingRows: AgentMessageRow[] = [
  {
    id: "m1",
    thread_id: "thread-1",
    role: "user",
    content: "uno",
    model: null,
    metadata: {},
    created_at: "2026-04-01T00:00:01.000Z",
  },
  {
    id: "m2",
    thread_id: "thread-1",
    role: "assistant",
    content: "dos",
    model: null,
    metadata: {},
    created_at: "2026-04-01T00:00:02.000Z",
  },
  {
    id: "m3",
    thread_id: "thread-1",
    role: "user",
    content: "tres",
    model: null,
    metadata: {},
    created_at: "2026-04-01T00:00:03.000Z",
  },
];

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      order(column: string, options: { ascending: boolean }) {
        state.orderCalls.push({ column, ascending: options.ascending });
        if (!options.ascending) {
          return {
            limit(limit: number) {
              state.limitCalls.push(limit);
              return Promise.resolve({
                data: [...ascendingRows].reverse().slice(0, limit),
                error: null,
              });
            },
          };
        }

        return Promise.resolve({ data: ascendingRows, error: null });
      },
    }),
  }),
}));

describe("supabase queries", () => {
  it("fetchAgentMessageRows limita por los ultimos mensajes y preserva orden cronologico", async () => {
    const { fetchAgentMessageRows } = await import("@/lib/supabase/queries");

    const rows = await fetchAgentMessageRows("thread-1", { limit: 2 });

    expect(state.orderCalls.at(-1)).toEqual({ column: "created_at", ascending: false });
    expect(state.limitCalls.at(-1)).toBe(2);
    expect(rows.map((row) => row.id)).toEqual(["m2", "m3"]);
  });

  it("fetchAgentMessageRows sin limite devuelve todo en orden cronologico", async () => {
    const { fetchAgentMessageRows } = await import("@/lib/supabase/queries");

    const rows = await fetchAgentMessageRows("thread-1");

    expect(state.orderCalls.at(-1)).toEqual({ column: "created_at", ascending: true });
    expect(rows.map((row) => row.id)).toEqual(["m1", "m2", "m3"]);
  });
});
