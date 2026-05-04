import { describe, expect, it } from "vitest";
import { getReusableTranscriptState } from "@/lib/reel-transcription";
import type { TextAsset, TranscriptionStatus } from "@/lib/types";

function buildPersistedState(input: {
  transcriptionStatus?: TranscriptionStatus;
  transcriptionModel?: string | null;
  transcriptionError?: string | null;
  transcriptionUpdatedAt?: string | null;
}) {
  return {
    transcriptionStatus: input.transcriptionStatus ?? "pending",
    transcriptionModel: input.transcriptionModel ?? null,
    transcriptionError: input.transcriptionError ?? null,
    transcriptionUpdatedAt: input.transcriptionUpdatedAt ?? null,
  };
}

function buildTranscriptAsset(input: Partial<TextAsset> = {}): TextAsset {
  return {
    id: input.id ?? "text-1",
    contentItemId: input.contentItemId ?? "content-1",
    sourceType: "transcript",
    content: input.content ?? "Transcripcion existente",
    language: input.language ?? "es",
    rawPayload: input.rawPayload ?? {},
    createdAt: input.createdAt ?? "2026-04-01T00:00:00.000Z",
    updatedAt: input.updatedAt ?? "2026-04-02T00:00:00.000Z",
  };
}

describe("reel transcription reuse", () => {
  it("reutiliza transcripciones existentes aunque no tengan mediaUrl en metadata", () => {
    const state = getReusableTranscriptState(
      buildPersistedState({
        transcriptionStatus: "failed",
        transcriptionError: "error anterior",
      }),
      buildTranscriptAsset(),
    );

    expect(state).toMatchObject({
      transcriptionStatus: "ready",
      transcriptionError: null,
      transcriptionUpdatedAt: "2026-04-02T00:00:00.000Z",
      shouldUpdate: true,
    });
  });

  it("no fuerza update cuando el item ya esta listo y el transcript no trae modelo", () => {
    const state = getReusableTranscriptState(
      buildPersistedState({
        transcriptionStatus: "ready",
        transcriptionModel: "google/gemini-2.5-flash-lite",
      }),
      buildTranscriptAsset(),
    );

    expect(state).toMatchObject({
      transcriptionModel: "google/gemini-2.5-flash-lite",
      shouldUpdate: false,
    });
  });

  it("normaliza el modelo cuando la metadata del transcript lo trae", () => {
    const state = getReusableTranscriptState(
      buildPersistedState({
        transcriptionStatus: "ready",
        transcriptionModel: "old-model",
      }),
      buildTranscriptAsset({
        rawPayload: { model: "google/gemini-2.5-flash-lite" },
      }),
    );

    expect(state).toMatchObject({
      transcriptionModel: "google/gemini-2.5-flash-lite",
      shouldUpdate: true,
    });
  });
});
