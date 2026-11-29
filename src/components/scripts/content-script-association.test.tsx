import { isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Select } from "@/components/ui/select";
import { ContentScriptAssociation } from "./content-script-association";

const { hooks, refresh } = vi.hoisted(() => ({
  hooks: { values: [] as unknown[], index: 0 },
  refresh: vi.fn(),
}));
vi.mock("react", async () => ({
  ...await vi.importActual<typeof import("react")>("react"),
  useState: (initial: unknown) => {
    const index = hooks.index++;
    if (!(index in hooks.values)) hooks.values[index] = typeof initial === "function" ? initial() : initial;
    return [hooks.values[index], (value: unknown) => {
      hooks.values[index] = typeof value === "function" ? value(hooks.values[index]) : value;
    }];
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

function findSelects(node: ReactNode): Array<{ onValueChange: (value: string) => void }> {
  if (Array.isArray(node)) return node.flatMap(findSelects);
  if (!isValidElement<{ children?: ReactNode; onValueChange?: (value: string) => void }>(node)) return [];
  const children = findSelects(node.props.children);
  return node.type === Select && node.props.onValueChange
    ? [{ onValueChange: node.props.onValueChange }, ...children]
    : children;
}

describe("association selector mutations", () => {
  const contentItemId = "content";
  const initial = [
    { id: "linked", title: "Vinculado", sourceContentItemId: contentItemId },
    { id: "free", title: "Libre", sourceContentItemId: null },
  ];
  const render = () => {
    hooks.index = 0;
    return ContentScriptAssociation({ contentItemId, scripts: initial });
  };
  beforeEach(() => {
    hooks.values = [];
    refresh.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("switches and detaches with the unchanged optimistic-concurrency PUT contract and projects full responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ scripts: [
        { ...initial[0], sourceContentItemId: null, document: { secret: "old document" } },
        { ...initial[1], sourceContentItemId: contentItemId, document: { secret: "new document" } },
      ] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ scripts: [
        { ...initial[1], document: { secret: "detached document" } },
      ] }) });
    vi.stubGlobal("fetch", fetchMock);

    findSelects(render())[1].onValueChange("free");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/content/content/script-association");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ scriptId: "free", expectedCurrentScriptId: "linked" });
    expect(hooks.values[0]).toEqual([
      { ...initial[0], sourceContentItemId: null },
      { ...initial[1], sourceContentItemId: contentItemId },
    ]);
    expect(JSON.stringify(hooks.values[0])).not.toContain("document");

    findSelects(render())[1].onValueChange("none");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ scriptId: null, expectedCurrentScriptId: "free" });
    expect(hooks.values[0]).toEqual([
      { ...initial[0], sourceContentItemId: null },
      initial[1],
    ]);
    expect(hooks.values[1]).toBe("");
  });

  it("keeps the prior association and exposes the server error on a conflict", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, json: async () => ({ error: "La asociación cambió." }),
    }));
    findSelects(render())[1].onValueChange("free");
    await vi.waitFor(() => expect(hooks.values[3]).toBe("La asociación cambió."));
    expect(hooks.values[0]).toEqual(initial);
    expect(hooks.values[1]).toBe("linked");
    expect(refresh).not.toHaveBeenCalled();
  });
});
