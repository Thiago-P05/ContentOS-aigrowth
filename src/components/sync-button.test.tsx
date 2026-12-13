import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { SyncButton } from "./sync-button";

const { router, hooks } = vi.hoisted(() => ({
  router: { refresh: vi.fn(), replace: vi.fn() },
  hooks: { values: [] as unknown[], index: 0 },
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));

vi.mock("react", async () => ({
  ...(await vi.importActual<typeof import("react")>("react")),
  useState: (initial: unknown) => {
    const index = hooks.index++;
    if (!(index in hooks.values)) {
      hooks.values[index] = typeof initial === "function" ? initial() : initial;
    }
    return [
      hooks.values[index],
      (value: unknown) => {
        hooks.values[index] =
          typeof value === "function" ? value(hooks.values[index]) : value;
      },
    ];
  },
}));

type TestProps = {
  children?: ReactNode;
  onClick?: () => void;
  [key: string]: unknown;
};

function findAll(
  node: ReactNode,
  predicate: (node: ReactElement<TestProps>) => boolean,
): ReactElement<TestProps>[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => findAll(child, predicate));
  }
  if (!isValidElement<TestProps>(node)) {
    return [];
  }
  return [
    ...(predicate(node) ? [node] : []),
    ...findAll(node.props.children, predicate),
  ];
}

function render() {
  hooks.index = 0;
  return SyncButton({
    enabled: true,
    mode: "dashboard",
    platform: "instagram",
    connectionId: "cuenta-a",
    label: "Sync",
  });
}

function syncButton(tree: ReactNode) {
  return findAll(tree, (node) => node.type === Button)[0];
}

describe("sync button refresh", () => {
  beforeEach(() => {
    hooks.values = [];
    router.refresh.mockReset();
    router.replace.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("navigates to a uniquely marked dashboard URL after a successful sync", async () => {
    vi.spyOn(Date, "now").mockReturnValue(123456);
    vi.stubGlobal("window", {
      location: { href: "http://localhost/dashboard?range=last30&platform=instagram" },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Refresh de dashboard completado." }),
    });
    vi.stubGlobal("fetch", fetchMock);

    syncButton(render()).props.onClick?.();

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(router.replace).toHaveBeenCalledWith(
      "/dashboard?range=last30&platform=instagram&_sync=123456",
      { scroll: false },
    );
    expect(router.refresh).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sync/run",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          platform: "instagram",
          connectionId: "cuenta-a",
          mode: "dashboard",
        }),
      }),
    );
    expect(hooks.values[0]).toBe("done");
    expect(hooks.values[1]).toBe("Refresh de dashboard completado.");
  });

  it("also refreshes when the sync completes with warnings", async () => {
    vi.stubGlobal("window", {
      location: { href: "http://localhost/dashboard" },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ warnings: ["youtube: cuenta-a: datos diarios no actualizados"] }),
      }),
    );

    syncButton(render()).props.onClick?.();

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(hooks.values[0]).toBe("warning");
  });

  it("falls back to router.refresh outside the browser", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ message: "Sincronizacion completada." }),
      }),
    );

    syncButton(render()).props.onClick?.();

    await vi.waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("does not refresh when the sync fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: "Ya hay una sincronizacion en curso." }),
      }),
    );

    syncButton(render()).props.onClick?.();

    await vi.waitFor(() =>
      expect(hooks.values[1]).toBe("Ya hay una sincronizacion en curso."),
    );
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
