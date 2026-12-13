import { libraryAccountLabel, resolveLibraryAccount } from "@/lib/content-library-account";
import { describe, expect, it } from "vitest";
import {
  CONTENT_LIBRARY_PAGE_SIZE,
  CONTENT_LIBRARY_SCAN_CHUNK_SIZE,
  CONTENT_LIBRARY_SCAN_MAX_CHUNKS,
  buildContentLibraryPageUrl,
  buildContentLibraryFilterUrl,
  createContentLibraryFingerprint,
  decodeContentLibraryCursor,
  encodeContentLibraryCursor,
  getCanonicalContentLibrarySortRedirect,
  isContentLibraryCandidateAfter,
  scanContentLibraryCandidates,
  type ContentLibraryCursorCandidate,
  type ContentLibraryPageUrlFilters,
} from "@/lib/content-library-pagination";

const filters: ContentLibraryPageUrlFilters = {
  range: "last30",
  section: "reels",
  platform: "instagram",
  connectionId: "connection-1",
  query: "summer launch",
};

it("maps account labels and legacy IDs only to available accounts", () => {
  const accounts = [{ id: "internal-account" }];
  const label = libraryAccountLabel(accounts[0].id);
  expect(buildContentLibraryPageUrl({ ...filters, connectionId: label }, 48)).not.toContain("internal-account");
  expect(resolveLibraryAccount(accounts, label)).toBe(accounts[0].id);
  expect(resolveLibraryAccount(accounts, accounts[0].id)).toBe(accounts[0].id);
  expect(resolveLibraryAccount([], label)).toBe("all");
});

it("links to the next batch without exposing a row cursor", () => {
  const url = buildContentLibraryPageUrl({ ...filters, connectionId: "all" }, 48);
  expect(url).toBe("/content?range=last30&section=reels&platform=instagram&q=summer+launch&offset=48");
});

function candidate(index: number, publishedAt = "2026-03-01T12:00:00.000Z"): ContentLibraryCursorCandidate {
  return {
    id: `content-${String(999 - index).padStart(3, "0")}`,
    publishedAt,
  };
}

describe("content library pagination", () => {
  it("encodes exactly the versioned cursor and validates its fingerprint", () => {
    const fingerprint = createContentLibraryFingerprint(filters);
    const encoded = encodeContentLibraryCursor({
      v: 1,
      fingerprint,
      publishedAt: "2026-03-01T12:00:00.000Z",
      id: "content-001",
    });

    expect(decodeContentLibraryCursor(encoded, fingerprint)).toEqual({
      v: 1,
      fingerprint,
      publishedAt: "2026-03-01T12:00:00.000Z",
      id: "content-001",
    });
    expect(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"))).toEqual({
      v: 1,
      fingerprint,
      publishedAt: "2026-03-01T12:00:00.000Z",
      id: "content-001",
    });
    expect(decodeContentLibraryCursor(encoded, createContentLibraryFingerprint({ ...filters, query: "other" }))).toBeNull();

    const withUnexpectedField = Buffer.from(
      JSON.stringify({
        v: 1,
        fingerprint,
        publishedAt: "2026-03-01T12:00:00.000Z",
        id: "content-001",
        extra: true,
      }),
    ).toString("base64url");
    expect(decodeContentLibraryCursor(withUnexpectedField, fingerprint)).toBeNull();
  });

  it("rejects malformed cursors", () => {
    expect(decodeContentLibraryCursor("not-a-cursor", createContentLibraryFingerprint(filters))).toBeNull();
    expect(
      decodeContentLibraryCursor(
        Buffer.from(
          JSON.stringify({
            v: 1,
            fingerprint: createContentLibraryFingerprint(filters),
            publishedAt: "2026-02-30T12:00:00.000Z",
            id: "content-001",
          }),
        ).toString("base64url"),
        createContentLibraryFingerprint(filters),
      ),
    ).toBeNull();
  });

  it("uses the fixed 48-item page boundary for defaults and maximums", () => {
    expect(CONTENT_LIBRARY_PAGE_SIZE).toBe(48);

    const rows = Array.from({ length: 49 }, (_, index) => candidate(index));
    const page = scanContentLibraryCandidates(rows, () => true, {
      exhausted: false,
      scanBudgetReached: false,
    });

    expect(page.items).toHaveLength(48);
    expect(page.nextCandidate).toEqual(rows[47]);
    expect(page.shouldContinueScanning).toBe(false);
  });

  it("continues equal timestamps by descending id without duplicate items", () => {
    const rows = Array.from({ length: 50 }, (_, index) => candidate(index));
    const first = scanContentLibraryCandidates(rows, () => true, {
      exhausted: false,
      scanBudgetReached: false,
    });
    const nextRows = rows.filter((row) =>
      isContentLibraryCandidateAfter(row, first.nextCandidate!),
    );
    const second = scanContentLibraryCandidates(nextRows, () => true, {
      exhausted: true,
      scanBudgetReached: false,
    });
    const ids = [...first.items, ...second.items].map((row) => row.id);

    expect(first.items.map((row) => row.id)).toEqual(rows.slice(0, 48).map((row) => row.id));
    expect(second.items.map((row) => row.id)).toEqual(rows.slice(48).map((row) => row.id));
    expect(new Set(ids)).toHaveLength(50);
  });

  it("returns the last examined candidate when the exact scan budget ends", () => {
    const candidates = Array.from(
      { length: CONTENT_LIBRARY_SCAN_CHUNK_SIZE * CONTENT_LIBRARY_SCAN_MAX_CHUNKS },
      (_, index) => candidate(index),
    );
    const page = scanContentLibraryCandidates(candidates, () => false, {
      exhausted: false,
      scanBudgetReached: true,
    });

    expect(page.items).toEqual([]);
    expect(page.nextCandidate).toEqual(candidates.at(-1));
    expect(page.shouldContinueScanning).toBe(false);
  });

  it("continues from the last examined row when the scan budget has fewer than 49 matches", () => {
    const candidates = Array.from(
      { length: CONTENT_LIBRARY_SCAN_CHUNK_SIZE * CONTENT_LIBRARY_SCAN_MAX_CHUNKS },
      (_, index) => candidate(index),
    );
    const page = scanContentLibraryCandidates(
      candidates,
      (item) => Number(item.id.slice(-3)) > 951,
      {
        exhausted: false,
        scanBudgetReached: true,
      },
    );

    expect(page.items).toHaveLength(CONTENT_LIBRARY_PAGE_SIZE);
    expect(page.nextCandidate).toEqual(candidates.at(-1));
  });

  it("redirects hidden top sorting to recent and resets cursors when filters change", () => {
    expect(getCanonicalContentLibrarySortRedirect("top", filters)).toBe(
      "/content?range=last30&section=reels&platform=instagram&connection=connection-1&q=summer+launch",
    );
    expect(
      buildContentLibraryFilterUrl(
        { ...filters, cursor: "old-cursor" },
        { range: "last60", platform: "tiktok", connectionId: "all" },
      ),
    ).toBe("/content?range=last60&section=reels&platform=tiktok&q=summer+launch");
  });
});
