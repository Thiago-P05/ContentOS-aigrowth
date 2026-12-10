import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentListItem, ContentScript } from "@/lib/types";
import { MonthView } from "./month-view";
import { CalendarScriptsProvider } from "./calendar-scripts";

const script: ContentScript = {
  id: "script-1",
  title: "Guion de prueba",
  status: "ready",
  workflowColumnId: "column-1",
  format: "POV",
  scheduledAt: "2026-11-15T12:00:00.000Z",
  sourceContentItemId: "published-1",
  sourceContentItemIds: ["published-1"],
  targetPlatforms: [],
  targetConnectionIds: [],
  creatorKind: "manual",
  creatorName: null,
  creatorAgentId: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  document: { blocks: [], images: [] },
};

const publishedItem: ContentListItem = {
  id: "published-1",
  platform: "instagram",
  connectionId: "ig-1",
  externalId: "external-1",
  title: "Video vinculado",
  caption: "Video vinculado",
  permalink: "https://example.invalid/reel",
  publishedAt: "2026-11-15T12:00:00.000Z",
  description: null,
  durationSeconds: null,
  thumbnailUrl: null,
  mediaUrl: null,
  status: "published",
  analysisStatus: "ready",
  analysisInputText: null,
  transcriptionStatus: "ready",
  transcriptionModel: null,
  transcriptionError: null,
  transcriptionUpdatedAt: null,
  rawPayload: {},
  latestMetrics: {},
  latestInsight: null,
  createdAt: "2026-11-15T12:00:00.000Z",
  updatedAt: "2026-11-15T12:00:00.000Z",
};

describe("MonthView calendar grid", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders only synced videos and never script cards, even when a script has a date and is linked to a video", () => {
    const html = renderToStaticMarkup(
      <CalendarScriptsProvider scripts={[script]}>
        <MonthView items={[publishedItem]} />
      </CalendarScriptsProvider>,
    );

    expect(html).toContain("Video vinculado");
    expect(html).toContain('href="https://example.invalid/reel"');
    expect(html).not.toContain("Guion de prueba");
    expect(html).not.toContain('aria-label="Guion:');
    expect(html).not.toContain("draggable");
  });
});
