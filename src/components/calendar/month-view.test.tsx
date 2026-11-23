import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentScript } from "@/lib/types";
import { MonthView } from "./month-view";
import { CalendarScriptsProvider } from "./calendar-scripts";

const script: ContentScript = {
  id: "script-1",
  title: "Guion de prueba",
  status: "ready",
  workflowColumnId: "column-1",
  format: "POV",
  scheduledAt: "2026-11-15T12:00:00.000Z",
  sourceContentItemId: null,
  targetPlatforms: [],
  targetConnectionIds: [],
  creatorKind: "manual",
  creatorName: null,
  creatorAgentId: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  document: { blocks: [], images: [] },
};

describe("MonthView script chip", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the chip without the left accent border and stays draggable", () => {
    const html = renderToStaticMarkup(
      <CalendarScriptsProvider scripts={[script]}>
        <MonthView connections={[]} workflowColumns={[]} />
      </CalendarScriptsProvider>,
    );
    const chip = html.match(/<button[^>]*aria-label="Guion: Guion de prueba[^>]*>/)?.[0];

    expect(chip).toBeDefined();
    expect(chip).not.toContain("border-l");
    expect(chip).not.toContain("border-line-strong");
    expect(chip).toContain('draggable="true"');
    expect(chip).toContain("bg-surface-elevated");
    expect(html).not.toContain('aria-label="Publicar');
  });
});
