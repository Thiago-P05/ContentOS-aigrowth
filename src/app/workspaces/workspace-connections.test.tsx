import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { applyDisconnectResult } from "./workspace-connections";
import { ConnectionsView } from "./connections-view";
import type { ConnectionsPayload } from "./connections-model";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const payload: ConnectionsPayload = {
  providers: { instagram: true, tiktok: true, youtube: false },
  connections: [
    { id: FIRST, platform: "instagram", accountUsername: "first", displayName: "Primera", status: "active" },
    { id: SECOND, platform: "tiktok", accountUsername: "second", displayName: "Segunda", status: "active" },
  ],
};
const snapshot = { workspaceId: A, phase: "ready" as const, payload, error: null };

describe("confirmed disconnect transition", () => {
  it("changes only the confirmed row immediately, before the refresh returns", () => {
    const updated = applyDisconnectResult(snapshot, A, FIRST, true);
    expect(updated.payload?.connections[0]).toMatchObject({ id: FIRST, status: "disconnected" });
    expect(updated.payload?.connections[1]).toBe(payload.connections[1]);
    expect(snapshot.payload.connections[0].status).toBe("active");
    const html = renderToStaticMarkup(
      <ConnectionsView workspaceId={A} phase="refreshing" payload={updated.payload} error={null}
        notice={null} announcement="" onRetry={() => {}} onDisconnect={() => {}} />,
    );
    expect(html).toContain('aria-label="Reconectar cuenta Primera de Instagram"');
    expect(html).toContain(`data-connection-id="${FIRST}"`);
    expect(html).not.toContain('aria-label="Desconectar Primera de Instagram"');
    expect(html).toContain('aria-label="Desconectar Segunda de TikTok"');
  });

  it("leaves a failed POST and a result for another workspace untouched", () => {
    expect(applyDisconnectResult(snapshot, A, FIRST, false)).toBe(snapshot);
    const other = { ...snapshot, workspaceId: B };
    expect(applyDisconnectResult(other, A, FIRST, true)).toBe(other);
    expect(other.payload.connections[0].status).toBe("active");
  });

  it("does not alter other ids or invent a missing payload", () => {
    const updated = applyDisconnectResult(snapshot, A, "33333333-3333-4333-8333-333333333333", true);
    expect(updated.payload?.connections).toEqual(payload.connections);
    const loading = { ...snapshot, payload: null };
    expect(applyDisconnectResult(loading, A, FIRST, true)).toBe(loading);
  });
});
