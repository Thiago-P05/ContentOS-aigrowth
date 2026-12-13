import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import type { ContentScript } from "@/lib/types";
import { ScriptDrawer } from "./script-drawer";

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

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!isValidElement<TestProps>(node)) return "";
  return textOf(node.props.children);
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

function renderDrawer(onSave: (snapshot: ContentScript) => Promise<void> = async () => {}) {
  hooks.index = 0;
  refs.index = 0;
  const element = ScriptDrawer({
    script,
    connections: [],
    workflowColumns: [],
    allowImageUploads: false,
    onClose: () => {},
    onSave,
    onDelete: async () => {},
  });
  if (!isValidElement(element)) throw new Error("ScriptDrawer no renderizó su contenido.");
  const content = element.type as (props: Record<string, unknown>) => ReactNode;
  return content(element.props as Record<string, unknown>);
}

function scriptDraft(): ContentScript | undefined {
  return hooks.values.find((value): value is ContentScript => (
    typeof value === "object" && value !== null && "id" in value && (value as ContentScript).id === "script-1"
  ));
}

function latestDraftRef() {
  return refs.values.find((ref) => {
    const value = ref.current as { id?: string } | null;
    return typeof value === "object" && value !== null && value.id === "script-1";
  }) as { current: ContentScript } | undefined;
}

describe("ScriptDrawer published pieces data", () => {
  beforeEach(() => {
    hooks.values = [];
    refs.values = [];
  });

  it("does not render the published-pieces panel or its link controls", () => {
    const tree = renderDrawer();
    const text = textOf(tree);
    expect(text).not.toContain("Piezas publicadas");
    expect(text).not.toContain("Piezas vinculadas");
    expect(text).not.toContain("Agregar piezas");
    expect(text).not.toContain("Desvincular");
    expect(findAll(tree, (node) => node.type === Button && Boolean(node.props["aria-label"]?.toString().startsWith("Desvincular")))).toEqual([]);
  });

  it("keeps the existing content-item links in the draft and in the save snapshot", async () => {
    const onSave = vi.fn<(snapshot: ContentScript) => Promise<void>>(async () => {});
    const tree = renderDrawer(onSave);

    expect(scriptDraft()?.sourceContentItemIds).toEqual(["piece-a", "piece-b"]);
    expect(scriptDraft()?.sourceContentItemId).toBeNull();

    const latest = latestDraftRef();
    if (!latest) throw new Error("No se encontró el borrador más reciente.");
    latest.current = { ...latest.current, title: "Guion editado" };

    const save = findAll(tree, (node) => node.type === Button).find((node) => textOf(node).includes("Guardar ahora"));
    if (!save) throw new Error("No se encontró «Guardar ahora».");
    save.props.onClick?.();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const snapshot = onSave.mock.calls[0][0];
    expect(snapshot.title).toBe("Guion editado");
    expect(snapshot.sourceContentItemIds).toEqual(["piece-a", "piece-b"]);
    expect(snapshot.sourceContentItemId).toBeNull();
  });
});
