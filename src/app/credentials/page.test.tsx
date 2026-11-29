import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadWorkspacesPage: vi.fn(),
  WorkspacesView: vi.fn(),
}));

vi.mock("../workspaces/workspaces-data", () => ({ loadWorkspacesPage: mocks.loadWorkspacesPage }));
vi.mock("../workspaces/workspaces-view", () => ({ WorkspacesView: mocks.WorkspacesView }));

import CredentialsPage, { metadata } from "./page";
import WorkspaceCredentialsRedirect from "../workspaces/credentials/page";

describe("credentials page routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads workspace data once and passes it to the credentials screen", async () => {
    const data = { status: "ready", workspaces: [], activeWorkspaceId: null };
    mocks.loadWorkspacesPage.mockResolvedValue(data);
    const page = await CredentialsPage();

    expect(metadata.title).toBe("Credenciales | Content OS");
    expect(mocks.loadWorkspacesPage).toHaveBeenCalledTimes(1);
    expect(page.type).toBe(mocks.WorkspacesView);
    expect(page.props).toEqual({ data, screen: "credentials" });
  });

  it("redirects the old route to the fixed canonical path without loading or rendering", () => {
    expect(() => WorkspaceCredentialsRedirect()).toThrowError(
      expect.objectContaining({ digest: "NEXT_REDIRECT;replace;/credentials;307;" }),
    );
    expect(mocks.loadWorkspacesPage).not.toHaveBeenCalled();
    expect(mocks.WorkspacesView).not.toHaveBeenCalled();
  });
});
