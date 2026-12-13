import { afterEach, expect, it, vi } from "vitest";
import { useLiveScripts, versionsChanged } from "./use-live-scripts";
import type { ContentScript } from "@/lib/types";

let cleanup: (() => void) | undefined;
vi.mock("react", () => ({ useEffect: (effect: () => () => void) => { cleanup = effect(); } }));

const scripts = [{ id: "a", updatedAt: "1" }] as ContentScript[];
const remote = [{ id: "a", updatedAt: "2" }] as ContentScript[];

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

it("detects edits, creations and deletions regardless of ordering", () => {
  const other = { id: "b", updatedAt: "1" };
  expect(versionsChanged([...scripts, other], [other, ...scripts])).toBe(false);
  expect(versionsChanged(scripts, remote)).toBe(true);
  expect(versionsChanged(scripts, [])).toBe(true);
  expect(versionsChanged([], scripts)).toBe(true);
});

it("only fetches full scripts on changes and ignores stale responses after local edits", async () => {
  let tick!: () => Promise<void>;
  const browser = Object.assign(new EventTarget(), {
    setInterval: (fn: typeof tick) => { tick = fn; return 1; },
    clearInterval: vi.fn(),
  });
  const tab = Object.assign(new EventTarget(), { hidden: true });
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json(scripts))
    .mockResolvedValueOnce(Response.json(remote))
    .mockResolvedValueOnce(Response.json(remote));
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", tab);
  const update = vi.fn();
  useLiveScripts(scripts, update, false, "a");
  await tick();
  expect(request).not.toHaveBeenCalled();
  tab.hidden = false;
  await tick();
  expect(request).toHaveBeenCalledTimes(1);
  // A deleted open script is preserved without reloading every document.
  await tick();
  expect(request).toHaveBeenCalledTimes(2);
  expect(update).not.toHaveBeenCalled();
  await tick();
  expect(request).toHaveBeenCalledTimes(4);
  const apply = update.mock.calls[0][0];
  expect(apply(scripts)).toEqual(remote);
  const local = [...scripts];
  expect(apply(local)).toBe(local);
});
