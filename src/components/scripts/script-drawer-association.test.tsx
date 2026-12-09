import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import type { ContentListItem, ContentScript } from "@/lib/types";
import { ScriptDrawer, type ScriptDrawerContentItem } from "./script-drawer";

// La lista liviana de /scripts puede entregar ContentListItem con métricas vacías.
type ContentListItemIsAccepted = ContentListItem extends ScriptDrawerContentItem ? true : never;
const contentListItemIsAccepted: ContentListItemIsAccepted = true;

const { hooks, refs } = vi.hoisted(() => ({
  hooks: { values: [] as unknown[], index: 0 },
  refs: { values: [] as Array<{ current: unknown }>, index: 0 },
}));
vi.mock("react", async () => ({
  ...await vi.importActual<typeof import("react")>("react"),
  useRef: (initial: unknown) => {
    const index = refs.index++;
    if (!(index in refs.values)) refs.values[index] = { current: initial };
    return refs.values[index];
  },
  useState: (initial: unknown) => {
    const index = hooks.index++;
    if (!(index in hooks.values)) hooks.values[index] = typeof initial === "function" ? initial() : initial;
    return [hooks.values[index], (value: unknown) => {
      hooks.values[index] = typeof value === "function" ? value(hooks.values[index]) : value;
    }];
  },
  useCallback: (callback: unknown) => callback,
  useEffect: () => {},
  useId: () => "test-id",
}));

type TestProps = {
  children?: ReactNode;
  onClick?: () => void;
  "aria-label"?: string;
  [key: string]: unknown;
};

function findAll(node: ReactNode, predicate: (node: ReactElement<TestProps>) => boolean): ReactElement<TestProps>[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, predicate));
  if (!isValidElement<TestProps>(node)) return [];
  return [
    ...(predicate(node) ? [node] : []),
    ...findAll(node.props.children, predicate),
  ];
}

function textOf(node: ReactElement<TestProps>): string {
  const children = node.props.children;
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.filter((child) => typeof child === "string" || typeof child === "number").join("");
  return "";
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const script: ContentScript = {
  id: "script-1",
  title: "Guion",
  status: "ready",
  workflowColumnId: null,
  format: null,
  scheduledAt: null,
  sourceContentItemId: null,
  sourceContentItemIds: ["piece-a", "piece-b"],
  targetPlatforms: [],
  targetConnectionIds: [],
  creatorKind: "manual",
  creatorName: null,
  creatorAgentId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  document: { blocks: [], images: [] },
};

const contentItems: ScriptDrawerContentItem[] = [
  { id: "piece-a", title: "Pieza A", caption: null, platform: "instagram", publishedAt: null },
  { id: "piece-b", title: "Pieza B", caption: null, platform: "tiktok", publishedAt: null },
  { id: "piece-c", title: "Pieza C", caption: null, platform: "youtube", publishedAt: null },
];

function renderDrawer(onChangeContentAssociation?: (scriptId: string, contentItemId: string, linked: boolean) => Promise<ContentScript | null>) {
  hooks.index = 0;
  refs.index = 0;
  const element = ScriptDrawer({
    script,
    connections: [],
    contentItems,
    associatedContentItemIds: [],
    workflowColumns: [],
    allowImageUploads: false,
    onClose: () => {},
    onSave: async () => {},
    onChangeContentAssociation,
    onDelete: async () => {},
  });
  if (!isValidElement(element)) throw new Error("ScriptDrawer no renderizó su contenido.");
  const content = element.type as (props: Record<string, unknown>) => ReactNode;
  return content(element.props as Record<string, unknown>);
}

function removeButton(tree: ReactNode, label: string) {
  return findAll(tree, (node) => node.type === Button && node.props["aria-label"] === label)[0];
}

function linkedIds() {
  return (hooks.values[0] as ContentScript).sourceContentItemIds ?? [];
}

describe("ScriptDrawer association serialization", () => {
  beforeEach(() => {
    hooks.values = [];
    refs.values = [];
  });

  it("accepts the lightweight ContentListItem catalog shape", () => {
    expect(contentListItemIsAccepted).toBe(true);
  });

  it("sends only one PUT for two rapid clicks, ignores stale arrays and allows the next operation", async () => {
    const first = deferred<ContentScript | null>();
    const second = deferred<ContentScript | null>();
    const onChange = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const firstButton = removeButton(renderDrawer(onChange), "Desvincular Pieza A");
    firstButton?.props.onClick?.();
    firstButton?.props.onClick?.();

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith("script-1", "piece-a", false);
    expect(hooks.values[8]).toBe(true);

    first.resolve({ ...script, sourceContentItemId: "piece-b", sourceContentItemIds: ["piece-b"] });
    await vi.waitFor(() => expect(linkedIds()).toEqual(["piece-b"]));
    expect(linkedIds()).not.toContain("piece-a");
    expect(hooks.values[8]).toBe(false);

    const afterFirst = renderDrawer(onChange);
    expect(removeButton(afterFirst, "Desvincular Pieza A")).toBeUndefined();
    const secondButton = removeButton(afterFirst, "Desvincular Pieza B");
    secondButton?.props.onClick?.();

    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(onChange).toHaveBeenLastCalledWith("script-1", "piece-b", false);
    second.resolve({ ...script, sourceContentItemId: null, sourceContentItemIds: [] });
    await vi.waitFor(() => expect(linkedIds()).toEqual([]));
    expect(hooks.values[8]).toBe(false);
  });

  it("releases the gate after a rejected association and keeps the previous links", async () => {
    const onChange = vi.fn()
      .mockRejectedValueOnce(new Error("No se pudo desvincular la pieza."))
      .mockResolvedValueOnce({ ...script, sourceContentItemId: "piece-b", sourceContentItemIds: ["piece-b"] });

    const firstButton = removeButton(renderDrawer(onChange), "Desvincular Pieza A");
    firstButton?.props.onClick?.();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(hooks.values[9]).toBe("No se pudo desvincular la pieza."));
    expect(hooks.values[8]).toBe(false);
    expect(linkedIds()).toEqual(["piece-a", "piece-b"]);

    const afterFailure = renderDrawer(onChange);
    const alert = findAll(afterFailure, (node) => node.props.role === "alert").map(textOf).join(" ");
    expect(alert).toContain("No se pudo desvincular la pieza.");
    expect(removeButton(afterFailure, "Desvincular Pieza A")).toBeDefined();

    removeButton(afterFailure, "Desvincular Pieza A")?.props.onClick?.();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(linkedIds()).toEqual(["piece-b"]));
    expect(hooks.values[9]).toBeNull();
    expect(hooks.values[8]).toBe(false);
  });
});
