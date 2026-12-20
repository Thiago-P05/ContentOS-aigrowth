import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Select, SelectItem } from "@/components/ui/select";
import { ContentScriptAssociation } from "./content-script-association";

const { hooks, refs, refresh } = vi.hoisted(() => ({
  hooks: { values: [] as unknown[], index: 0 },
  refs: { values: [] as Array<{ current: unknown }>, index: 0 },
  refresh: vi.fn(),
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
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

type TestProps = {
  children?: ReactNode;
  value?: string;
  onValueChange?: (value: string) => void;
  onChange?: (event: { target: { value: string } }) => void;
  onSubmit?: (event: { preventDefault: () => void }) => void;
  onClick?: () => void;
  list?: string;
  type?: string;
  maxLength?: number;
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

const contentItemId = "content";
const initial = [
  { id: "linked", title: "Vinculado", sourceContentItemId: contentItemId, sourceContentItemIds: [contentItemId], format: "Reel" },
  { id: "free", title: "Libre", sourceContentItemId: null, sourceContentItemIds: [], format: "Animación" },
  { id: "other", title: "Otro video", sourceContentItemId: "other-content", sourceContentItemIds: ["other-content"], format: "Entrevista" },
];

type Setup = { scripts?: typeof initial; contentFormat?: string | null };

function render({ scripts = initial, contentFormat = null }: Setup = {}) {
  hooks.index = 0;
  refs.index = 0;
  return ContentScriptAssociation({ contentItemId, contentFormat, scripts });
}

function associationSelect(tree: ReactNode) {
  return findAll(tree, (node) => node.type === Select)[0];
}

function formatInput(tree: ReactNode) {
  return findAll(tree, (node) => node.type === "input" && node.props.list === "content-format-suggestions")[0];
}

function formatForm(tree: ReactNode) {
  return findAll(tree, (node) => node.type === "form")[0];
}

function buttonWithText(tree: ReactNode, text: string) {
  return findAll(tree, (node) => node.type === Button && textOf(node) === text)[0];
}

async function submitFormat(setup: Setup, value: string) {
  formatInput(render(setup)).props.onChange?.({ target: { value } });
  const submit = formatForm(render(setup)).props.onSubmit;
  expect(submit).toBeTypeOf("function");
  submit?.({ preventDefault: vi.fn() });
}

describe("content script association and format", () => {
  beforeEach(() => {
    hooks.values = [];
    refs.values = [];
    refresh.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("offers every script, including scripts linked to other pieces", () => {
    const values = findAll(render(), (node) => node.type === SelectItem).map((node) => node.props.value);
    expect(values).toEqual(["none", "linked", "free", "other"]);
    expect(associationSelect(render()).props.value).toBe("linked");
  });

  it("switches and detaches with the unchanged optimistic-concurrency PUT contract and projects the response without documents", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ scripts: [
        { ...initial[0], sourceContentItemId: null, sourceContentItemIds: [], document: { secret: "old document" } },
        { ...initial[1], sourceContentItemId: contentItemId, sourceContentItemIds: [contentItemId], document: { secret: "new document" } },
      ] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ scripts: [
        { ...initial[1], sourceContentItemId: null, sourceContentItemIds: [], document: { secret: "detached document" } },
      ] }) });
    vi.stubGlobal("fetch", fetchMock);

    associationSelect(render()).props.onValueChange?.("free");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/content/content/script-association");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ scriptId: "free", expectedCurrentScriptId: "linked" });
    expect(hooks.values[0]).toEqual([
      { ...initial[0], sourceContentItemId: null, sourceContentItemIds: [] },
      { ...initial[1], sourceContentItemId: contentItemId, sourceContentItemIds: [contentItemId] },
      initial[2],
    ]);
    expect(JSON.stringify(hooks.values[0])).not.toContain("document");
    expect(hooks.values[1]).toBe("free");

    associationSelect(render()).props.onValueChange?.("none");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ scriptId: null, expectedCurrentScriptId: "free" });
    expect(hooks.values[0]).toEqual([
      { ...initial[0], sourceContentItemId: null, sourceContentItemIds: [] },
      { ...initial[1], sourceContentItemId: null, sourceContentItemIds: [] },
      initial[2],
    ]);
    expect(hooks.values[1]).toBe("");
  });

  it("keeps the format draft and saved value when only the associated script changes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ scripts: [
      { ...initial[0], sourceContentItemId: null, sourceContentItemIds: [] },
      { ...initial[1], sourceContentItemId: contentItemId, sourceContentItemIds: [contentItemId] },
    ] }) });
    vi.stubGlobal("fetch", fetchMock);

    associationSelect(render({ contentFormat: "Reel" })).props.onValueChange?.("free");
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));

    expect(hooks.values[4]).toBe("Reel");
    expect(hooks.values[5]).toBe("Reel");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/content/content/script-association");
    expect(fetchMock.mock.calls[0][1].method).toBe("PUT");
  });

  it("keeps the prior association and exposes the server error on a conflict", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, json: async () => ({ error: "La asociación cambió." }),
    }));
    associationSelect(render()).props.onValueChange?.("free");
    await vi.waitFor(() => expect(hooks.values[3]).toBe("La asociación cambió."));
    expect(hooks.values[0]).toEqual(initial);
    expect(hooks.values[1]).toBe("linked");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("suggests deduplicated real formats from all scripts and preserves the current legacy value", () => {
    const scripts = [
      ...initial,
      { id: "animation-a", title: "Animado", sourceContentItemId: "piece-a", sourceContentItemIds: ["piece-a"], format: "  Animación  " },
      { id: "animation-b", title: "Otro animado", sourceContentItemId: "piece-b", sourceContentItemIds: ["piece-b"], format: "ANIMACIÓN" },
    ];
    const tree = render({ scripts, contentFormat: "Legacy" });
    const input = formatInput(tree);
    const datalist = findAll(tree, (node) => node.type === "datalist")[0];
    const options = findAll(datalist.props.children, (node) => node.type === "option").map((node) => node.props.value);

    expect(input.props.value).toBe("Legacy");
    expect(input.props.maxLength).toBe(100);
    expect(options).toEqual(["Animación", "Entrevista", "Legacy", "Reel"]);
  });

  it("saves a suggested format chosen for a piece already linked elsewhere and then falls back to the server value", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ contentFormat: "Animación" }) });
    vi.stubGlobal("fetch", fetchMock);

    await submitFormat({ contentFormat: "Reel" }, "Animación");
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Animación"));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/content/content");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ contentFormat: "Animación" });
    expect(hooks.values[4]).toBe("Animación");
    expect(hooks.values[8]).toBe("saved");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("accepts free text and restores the linked script format from the server", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ contentFormat: "Nuevo formato" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ contentFormat: "Reel" }) });
    vi.stubGlobal("fetch", fetchMock);

    const setup = { contentFormat: "Reel" };
    await submitFormat(setup, "  Nuevo   formato ");
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Nuevo formato"));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ contentFormat: "Nuevo formato" });

    buttonWithText(render(setup), "Usar formato del guion").props.onClick?.();
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Reel"));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ contentFormat: null });
    expect(hooks.values[4]).toBe("Reel");
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("disables the input and ignores duplicate submits while a deferred save is in flight", async () => {
    let resolveResponse!: (value: { ok: boolean; json: () => Promise<{ contentFormat: string }> }) => void;
    const response = new Promise<{ ok: boolean; json: () => Promise<{ contentFormat: string }> }>((resolve) => {
      resolveResponse = resolve;
    });
    const fetchMock = vi.fn().mockReturnValue(response);
    vi.stubGlobal("fetch", fetchMock);
    const setup = { contentFormat: "Reel" };

    formatInput(render(setup)).props.onChange?.({ target: { value: "Animación" } });
    const submit = formatForm(render(setup)).props.onSubmit;
    expect(submit).toBeTypeOf("function");
    submit?.({ preventDefault: vi.fn() });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(formatInput(render(setup)).props.disabled).toBe(true);
    expect(formatForm(render(setup)).props["aria-busy"]).toBe(true);
    // Aun si un evento programático llegara durante el guardado, no puede pisar el borrador enviado.
    formatInput(render(setup)).props.onChange?.({ target: { value: "Otra edición" } });
    expect(hooks.values[4]).toBe("Animación");

    submit?.({ preventDefault: vi.fn() });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveResponse({ ok: true, json: async () => ({ contentFormat: "Animación" }) });
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Animación"));
    expect(hooks.values[4]).toBe("Animación");
    expect(formatInput(render(setup)).props.disabled).toBe(false);
    expect(formatForm(render(setup)).props["aria-busy"]).toBe(false);
  });

  it("shows the server-confirmed format after the response, not just the typed draft", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ contentFormat: "Animación editorial" }),
    }));

    await submitFormat({ contentFormat: "Reel" }, "animacion editorial");
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Animación editorial"));
    expect(hooks.values[4]).toBe("Animación editorial");
    expect(hooks.values[7]).toBeNull();
  });

  it("keeps the draft, reports the failure and allows a retry instead of simulating success", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Formato inválido." }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ contentFormat: "Animación" }) });
    vi.stubGlobal("fetch", fetchMock);

    const setup = { contentFormat: "Reel" };
    await submitFormat(setup, "Animación");
    await vi.waitFor(() => expect(hooks.values[7]).toBe("Formato inválido."));
    expect(hooks.values[4]).toBe("Animación");
    expect(hooks.values[5]).toBe("Reel");
    expect(hooks.values[8]).toBe("idle");
    expect(refresh).not.toHaveBeenCalled();
    expect(formatInput(render(setup)).props.disabled).toBe(false);

    formatForm(render(setup)).props.onSubmit?.({ preventDefault: vi.fn() });
    await vi.waitFor(() => expect(hooks.values[5]).toBe("Animación"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(hooks.values[7]).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
