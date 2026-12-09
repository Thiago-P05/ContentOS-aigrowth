import { describe, expect, it } from "vitest";
import { fetchAllRows } from "@/lib/supabase/pagination";

describe("fetchAllRows", () => {
  it("advances by the real page length when the server cap is below the requested page", async () => {
    const all = [0, 1, 2, 3, 4];
    const calls: Array<[number, number]> = [];

    const rows = await fetchAllRows(async (from, to) => {
      calls.push([from, to]);
      return { data: all.slice(from, from + 2), error: null };
    }, 1000);

    expect(rows).toEqual(all);
    expect(calls.map(([from]) => from)).toEqual([0, 2, 4, 5]);
  });

  it("requests one final empty page after an exact multiple", async () => {
    const all = [0, 1, 2, 3];
    const calls: number[] = [];

    const rows = await fetchAllRows(async (from) => {
      calls.push(from);
      return { data: all.slice(from, from + 2), error: null };
    }, 1000);

    expect(rows).toEqual(all);
    expect(calls).toEqual([0, 2, 4]);
  });

  it("returns an empty array after one empty page", async () => {
    const calls: number[] = [];

    const rows = await fetchAllRows(async (from) => {
      calls.push(from);
      return { data: [], error: null };
    }, 1000);

    expect(rows).toEqual([]);
    expect(calls).toEqual([0]);
  });
});
