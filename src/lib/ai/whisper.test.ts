import { readFile } from "node:fs/promises";
import { Input, BufferSource, MP4 } from "mediabunny";
import { expect, it } from "vitest";
import { extractSpeechAudio } from "./whisper";

it("removes video and preserves real AAC audio for Whisper", async () => {
  // One second of synthetic color + sine, no external media.
  const media = await readFile("src/lib/ai/fixtures/tone.mp4");
  const audio = await extractSpeechAudio(media, "video/mp4");
  expect(audio.format).toBe("m4a");
  const input = new Input({ source: new BufferSource(Buffer.from(audio.data, "base64")), formats: [MP4] });
  try {
    expect(await input.getPrimaryVideoTrack()).toBeNull();
    expect(await (await input.getPrimaryAudioTrack())?.getCodec()).toBe("aac");
    expect(await input.computeDuration()).toBeCloseTo(1, 1);
  } finally {
    input.dispose();
  }
});

it("rejects invalid media locally", async () => {
  await expect(extractSpeechAudio(Buffer.from("invalid"), "video/mp4")).rejects.toThrow("pista de audio");
});
