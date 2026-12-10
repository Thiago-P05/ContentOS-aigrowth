import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContentDetailPage from "./page";
import { ContentScriptAssociation } from "@/components/scripts/content-script-association";

const { detail, options, notFound } = vi.hoisted(() => ({
  detail: vi.fn(), options: vi.fn(), notFound: vi.fn(() => { throw new Error("not found"); }),
}));
vi.mock("@/lib/server-auth", () => ({ requireAllowedPageUser: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  getContentPageDetail: detail,
  listContentScriptAssociationOptions: options,
}));
vi.mock("next/navigation", () => ({ notFound, useRouter: vi.fn() }));

function findAssociation(node: ReactNode): Record<string, unknown> | undefined {
  if (Array.isArray(node)) {
    return node.map(findAssociation).find(Boolean);
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  if (node.type === ContentScriptAssociation) return node.props as Record<string, unknown>;
  return findAssociation(node.props.children);
}

describe("content page association boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    detail.mockResolvedValue({
      item: {
        id: "12345678-1234-4234-8234-123456789abc",
        platform: "instagram", externalId: "1", title: "Publicación", caption: null,
        contentFormat: null, rawPayload: {}, publishedAt: "2026-01-01T00:00:00Z",
        thumbnailUrl: null, mediaUrl: null,
      },
      snapshots: [], textAssets: [], insight: null,
    });
    options.mockResolvedValue([{
      id: "script",
      title: "Guion",
      format: "Animación",
      sourceContentItemId: "other-content",
      sourceContentItemIds: ["other-content"],
      linkedToCurrentContentItem: false,
    }]);
  });

  it("passes only the repository projection as client props", async () => {
    const id = "12345678-1234-4234-8234-123456789abc";
    const tree = await ContentDetailPage({ params: Promise.resolve({ id }) });
    expect(options).toHaveBeenCalledWith(id);
    const props = findAssociation(tree);
    expect(props?.scripts).toEqual([{
      id: "script",
      title: "Guion",
      format: "Animación",
      sourceContentItemId: "other-content",
      sourceContentItemIds: ["other-content"],
      linkedToCurrentContentItem: false,
    }]);
    expect(JSON.stringify(props)).not.toContain("document");
  });

  it("lets detail retain notFound and error behavior for invalid ids", async () => {
    detail.mockResolvedValueOnce(null);
    await expect(ContentDetailPage({ params: Promise.resolve({ id: "invalid" }) })).rejects.toThrow("not found");
    expect(options).toHaveBeenCalledWith("invalid");
    const failure = new Error("invalid input syntax for type uuid");
    detail.mockRejectedValueOnce(failure);
    await expect(ContentDetailPage({ params: Promise.resolve({ id: "invalid" }) })).rejects.toBe(failure);
    expect(notFound).toHaveBeenCalledTimes(1);
  });
});
