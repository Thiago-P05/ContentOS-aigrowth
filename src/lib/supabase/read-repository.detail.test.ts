import { describe, expect, it, vi } from "vitest";

const {
  fetchContentRowByIdMock,
  fetchInsightRowByContentItemMock,
  fetchSnapshotRowsByContentItemMock,
  fetchTextAssetRowsByContentItemMock,
} = vi.hoisted(() => ({
  fetchContentRowByIdMock: vi.fn(),
  fetchInsightRowByContentItemMock: vi.fn(),
  fetchSnapshotRowsByContentItemMock: vi.fn(),
  fetchTextAssetRowsByContentItemMock: vi.fn(),
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return { ...actual, hasSupabaseConfig: () => true };
});

vi.mock("@/lib/supabase/queries", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase/queries")>(
    "@/lib/supabase/queries",
  );
  return {
    ...actual,
    fetchContentRowById: fetchContentRowByIdMock,
    fetchInsightRowByContentItem: fetchInsightRowByContentItemMock,
    fetchSnapshotRowsByContentItem: fetchSnapshotRowsByContentItemMock,
    fetchTextAssetRowsByContentItem: fetchTextAssetRowsByContentItemMock,
  };
});

import { getContentDetail } from "@/lib/supabase/read-repository";

describe("getContentDetail", () => {
  it("does not query Supabase for an invalid content item id", async () => {
    fetchContentRowByIdMock.mockRejectedValue(new Error("query should not run"));
    fetchSnapshotRowsByContentItemMock.mockRejectedValue(new Error("query should not run"));
    fetchTextAssetRowsByContentItemMock.mockRejectedValue(new Error("query should not run"));
    fetchInsightRowByContentItemMock.mockRejectedValue(new Error("query should not run"));

    await expect(getContentDetail("preview")).resolves.toBeNull();

    expect(fetchContentRowByIdMock).not.toHaveBeenCalled();
    expect(fetchSnapshotRowsByContentItemMock).not.toHaveBeenCalled();
    expect(fetchTextAssetRowsByContentItemMock).not.toHaveBeenCalled();
    expect(fetchInsightRowByContentItemMock).not.toHaveBeenCalled();
  });
});
