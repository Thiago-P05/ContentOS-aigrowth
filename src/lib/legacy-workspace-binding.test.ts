import { describe, expect, it } from "vitest";
import { resolveLegacyWorkspaceId } from "./legacy-workspace-binding";

const owner = "abcdefab-abcd-4abc-8abc-abcdefabcdef";
const workspace = "12345678-1234-4123-8123-123456789abc";
const other = "22222222-2222-4222-8222-222222222222";

describe("legacy workspace binding", () => {
  it("requires canonical configuration, authenticated owner and an owned workspace", () => {
    const owned = [{ id: workspace }];
    expect(resolveLegacyWorkspaceId(owner, owned, owner, workspace)).toBe(workspace);
    expect(resolveLegacyWorkspaceId(owner, owned, undefined, workspace)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, owned, owner, undefined)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, owned, "not-a-uuid", workspace)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, owned, owner, "not-a-uuid")).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, owned, owner.toUpperCase(), workspace)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, owned, owner, workspace.toUpperCase())).toBeNull();
    expect(resolveLegacyWorkspaceId(other, owned, owner, workspace)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, [{ id: other }], owner, workspace)).toBeNull();
    expect(resolveLegacyWorkspaceId(owner, [], owner, workspace)).toBeNull();
  });
});
