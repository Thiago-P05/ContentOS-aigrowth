import { beforeEach, describe, expect, it, vi } from "vitest";
import { transcribePendingWorkflow, transcribeVideoStep } from "@/workflows/transcribe-pending";

const mocks = vi.hoisted(() => ({ sleep: vi.fn(), list: vi.fn(), transcribe: vi.fn() }));

vi.mock("workflow", () => ({ sleep: mocks.sleep }));
vi.mock("@/lib/sync/run-pending-transcriptions", () => ({
  listPendingTranscriptionIds: mocks.list,
  transcribePendingVideo: mocks.transcribe,
}));

describe("transcribePendingWorkflow", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.transcribe.mockResolvedValue({ eligible: true, attempted: true, durationMs: 1, outcome: "ready", error: "x" });
  });

  it("drena un backlog mayor que un lote, un video por step y con sleep entre videos", async () => {
    const batches = [["a", "b"], ["c"], []];
    const seenPerList: string[][] = [];
    mocks.list.mockImplementation(async (seen: string[]) => {
      seenPerList.push([...seen]);
      return batches.shift();
    });

    await expect(transcribePendingWorkflow()).resolves.toEqual({ processed: 3 });

    expect(mocks.transcribe.mock.calls.map(([id]) => id)).toEqual(["a", "b", "c"]);
    expect(seenPerList).toEqual([[], ["a", "b"], ["a", "b", "c"]]);
    expect(mocks.sleep).toHaveBeenCalledTimes(2);
  });

  it("sigue con los demas videos si uno falla", async () => {
    mocks.list.mockResolvedValueOnce(["a", "b"]).mockResolvedValueOnce([]);
    mocks.transcribe.mockRejectedValueOnce(new Error("killed"));

    await expect(transcribePendingWorkflow()).resolves.toEqual({ processed: 2 });
    expect(mocks.transcribe).toHaveBeenCalledTimes(2);
  });

  it("no reintenta solo el step pago y solo devuelve el resultado, sin textos", async () => {
    expect((transcribeVideoStep as { maxRetries?: number }).maxRetries).toBe(0);
    await expect(transcribeVideoStep("a")).resolves.toEqual({ outcome: "ready", attempted: true });
  });
});
