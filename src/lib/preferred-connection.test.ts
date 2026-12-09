import { describe, expect, it } from "vitest";
import { resolvePreferredConnectionId } from "@/lib/preferred-connection";
import type { PlatformConnection } from "@/lib/types";

function buildConnection(
  id: string,
  accountUsername: string | null,
): PlatformConnection {
  return {
    id,
    platform: "instagram",
    accountExternalId: `ext-${id}`,
    accountUsername,
    displayName: accountUsername,
    tokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scopes: [],
    status: "active",
    rawProfile: {},
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
  };
}

describe("preferred connection", () => {
  it("prioriza una connection valida pedida en URL", () => {
    const connections = [
      buildConnection("one", "cuenta-a"),
      buildConnection("two", "cuenta-b"),
    ];

    expect(resolvePreferredConnectionId(connections, "two")).toBe("two");
  });

  it("usa la primera conexion disponible si no hay preferencia explicita", () => {
    const connections = [
      buildConnection("one", "cuenta-a"),
      buildConnection("two", "cuenta-b"),
    ];

    expect(resolvePreferredConnectionId(connections, null)).toBe("one");
  });

  it("respeta preferredUsername cuando se pasa un valor no vacio", () => {
    const connections = [
      buildConnection("one", "cuenta-a"),
      buildConnection("two", "cuenta-b"),
    ];

    expect(resolvePreferredConnectionId(connections, null, " Cuenta-B ")).toBe("two");
  });

  it("vuelve a la primera conexion si la preferida no existe", () => {
    const connections = [
      buildConnection("one", "cuenta-a"),
      buildConnection("two", "cuenta-b"),
    ];

    expect(resolvePreferredConnectionId(connections, null, "cuenta-c")).toBe("one");
    expect(resolvePreferredConnectionId(connections, null, "   ")).toBe("one");
  });

  it("devuelve null si no hay conexiones", () => {
    expect(resolvePreferredConnectionId([], null)).toBeNull();
  });
});
