import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { completePublishReceipt, getPublishJob, listPublishJobs, reservePublishJob, updatePublishJob } from "./store";
import type { PublishJobPatch, ReservePublishJobInput } from "./types";

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn() }));

const input = {
  ownerId: "owner", scriptId: "script", connectionId: "connection", uploadId: "upload",
  platform: "instagram", caption: "original",
} satisfies ReservePublishJobInput;

const row = {
  id: "job", owner_id: input.ownerId, script_id: input.scriptId, connection_id: input.connectionId,
  upload_id: input.uploadId, platform: input.platform, caption: input.caption, status: "starting",
  version: 0, error_code: null, provider_id: null, remote_post_id: null, created_at: "created", updated_at: "updated",
};

const request = vi.fn<typeof fetch>();
function response(rows: unknown[]) {
  return Response.json(rows);
}
function query(index = 0) {
  const [url] = request.mock.calls[index]!;
  const parsed = new URL(String(url));
  expect(parsed.pathname).toBe("/rest/v1/script_publish_jobs");
  return parsed.searchParams;
}
function expectScope(params: URLSearchParams) {
  expect(params.get("owner_id")).toBe("eq.owner");
  expect(params.get("script_id")).toBe("eq.script");
}

beforeEach(() => {
  request.mockReset();
  vi.mocked(getSupabaseAdmin).mockReturnValue(createClient<Record<string, never>>(
    "https://example.test", "mock-key", { auth: { persistSession: false }, global: { fetch: request } },
  ));
});

describe("publication job store", () => {
  it("scopes jobs by owner and script, with a stable list order and a job-specific lookup", async () => {
    request.mockResolvedValueOnce(response([row])).mockResolvedValueOnce(response([]));
    await expect(listPublishJobs("owner", "script")).resolves.toMatchObject([{
      id: "job", ownerId: "owner", scriptId: "script", connectionId: "connection", uploadId: "upload",
    }]);
    await expect(getPublishJob("owner", "script", "other")).resolves.toBeNull();
    expectScope(query());
    expect(query().get("order")).toBe("created_at.desc,id.desc");
    expectScope(query(1));
    expect(query(1).get("id")).toBe("eq.other");
  });

  it("uses insert-ignore for simultaneous reservations and returns the original job to the loser", async () => {
    let saved: typeof row | undefined;
    request.mockImplementation(async (_url, options) => {
      if (options?.method === "POST") {
        if (saved) return response([]);
        saved = { ...row, ...JSON.parse(String(options.body)) };
      }
      return response(saved ? [saved] : []);
    });
    const [first, replay] = await Promise.all([
      reservePublishJob(input), reservePublishJob({ ...input, caption: "modified" }),
    ]);
    expect(first).toMatchObject({ created: true, job: { status: "starting", version: 0, caption: "original" } });
    expect(replay).toEqual({ created: false, job: first.job });
    expect(request).toHaveBeenCalledTimes(3);
    for (const index of [0, 1]) {
      expect(query(index).get("on_conflict")).toBe("script_id,connection_id,upload_id");
      expect(new Headers(request.mock.calls[index]![1]?.headers).get("prefer"))
        .toContain("resolution=ignore-duplicates");
    }
    expectScope(query(2));
    expect(query(2).get("connection_id")).toBe("eq.connection");
    expect(query(2).get("upload_id")).toBe("eq.upload");
  });

  it("does not return a conflicting reservation outside the caller's owner scope", async () => {
    request.mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([]));
    await expect(reservePublishJob(input)).rejects.toThrow("Unable to resolve publication reservation");
    expectScope(query(1));
  });

  it("sets the next version only through owner/script/id/version CAS and ignores stale writes", async () => {
    request.mockResolvedValueOnce(response([row]))
      .mockResolvedValueOnce(response([{ ...row, version: 1, status: "processing", provider_id: "v_pub_url~v2.5" }]))
      .mockResolvedValueOnce(response([]));
    const job = await getPublishJob("owner", "script", "job");
    const patch = { status: "processing", providerId: "v_pub_url~v2.5" } as const;
    await expect(updatePublishJob(job!, patch)).resolves.toMatchObject({ version: 1, providerId: patch.providerId });
    await expect(updatePublishJob(job!, { status: "failed" })).resolves.toBeNull();
    for (const index of [1, 2]) {
      expectScope(query(index));
      expect(query(index).get("id")).toBe("eq.job");
      expect(query(index).get("version")).toBe("eq.0");
    }
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toEqual({
      version: 1, status: "processing", provider_id: "v_pub_url~v2.5",
    });
  });

  it("sends only the exact job scope and operation to the atomic receipt RPC, without a stale version", async () => {
    request.mockResolvedValueOnce(response([row]))
      .mockResolvedValueOnce(response([{ ...row, version: 3, status: "processing", provider_id: "3456" }]))
      .mockResolvedValueOnce(response([{ ...row, version: 9, status: "published", provider_id: "3456", remote_post_id: "7890" }]));
    const job = (await getPublishJob("owner", "script", "job"))!;
    const processing = await completePublishReceipt(job, { kind: "init", providerId: "3456" });
    expect(processing).toMatchObject({ status: "processing", version: 3, providerId: "3456" });
    await expect(completePublishReceipt(processing!, { kind: "publish", containerId: "3456", remotePostId: "7890" }))
      .resolves.toMatchObject({ status: "published", version: 9, providerId: "3456", remotePostId: "7890" });

    const scope = {
      p_job_id: "job", p_owner_id: "owner", p_script_id: "script",
      p_connection_id: "connection", p_upload_id: "upload", p_platform: "instagram",
    };
    const calls = [
      { p_kind: "init", p_container_id: null, p_receipt_id: "3456" },
      { p_kind: "publish", p_container_id: "3456", p_receipt_id: "7890" },
    ];
    expect(request).toHaveBeenCalledTimes(3);
    for (const [index, operation] of calls.entries()) {
      const [url, options] = request.mock.calls[index + 1]!;
      expect(new URL(String(url)).pathname).toBe("/rest/v1/rpc/complete_script_publish_receipt");
      expect(options?.method).toBe("POST");
      expect(JSON.parse(String(options?.body))).toEqual({ ...scope, ...operation });
    }
  });

  it("distinguishes a predicate no-op from a sanitized RPC error and rejects unsafe IDs before dispatch", async () => {
    request.mockResolvedValueOnce(response([row])).mockResolvedValueOnce(response([])).mockResolvedValueOnce(
      Response.json({ code: "42501", message: "private upstream details" }, { status: 403 }),
    );
    const job = (await getPublishJob("owner", "script", "job"))!;
    await expect(completePublishReceipt(job, { kind: "init", providerId: "https://example.test/?token=secret" }))
      .rejects.toThrow("Invalid publication provider identifier");
    await expect(completePublishReceipt(job, { kind: "init", providerId: "3456" })).resolves.toBeNull();
    await expect(completePublishReceipt(job, { kind: "init", providerId: "3456" }))
      .rejects.toThrow(/^Unable to complete publication receipt$/);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("does not persist raw error strings or URL-shaped provider IDs or expose upstream SQL errors", async () => {
    request.mockResolvedValueOnce(response([row])).mockResolvedValueOnce(
      Response.json({ code: "42501", message: "private upstream details" }, { status: 403 }),
    );
    const job = (await getPublishJob("owner", "script", "job"))!;
    await expect(updatePublishJob(job, { providerId: "https://example.test/?token=secret" }))
      .rejects.toThrow("Invalid publication provider identifier");
    await expect(updatePublishJob(job, {
      status: "failed", errorCode: "token-secret" as PublishJobPatch["errorCode"],
    })).rejects.toThrow("Unable to update publication job");
    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(request.mock.calls[1]![1]?.body))).toEqual({
      version: 1, status: "failed", error_code: "publication_failed",
    });
  });
});
