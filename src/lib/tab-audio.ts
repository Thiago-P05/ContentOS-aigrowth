import { SecurityError } from "./security-error";

const MAX_BYTES = 4_000_000;

export async function readTabAudio(request: Request, platform: string) {
  if (platform !== "youtube" || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "audio/webm") {
    throw new SecurityError(415, "Solo se admite audio WebM de una pestaña de YouTube.");
  }
  const tooLarge = () => new SecurityError(413, "El audio supera los 4 MB.");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw tooLarge();
  if (!request.body) throw new SecurityError(400, "Falta el audio.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks, size);
  const { Input, BufferSource, WEBM } = await import("mediabunny");
  const input = new Input({ source: new BufferSource(bytes), formats: [WEBM] });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || await track.getCodec() !== "opus" || await input.getPrimaryVideoTrack()) throw new Error();
    const seconds = await input.computeDuration();
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 545) throw new Error();
    return bytes;
  } catch {
    throw new SecurityError(400, "Grabación inválida. Usá solo audio de pestaña, entre 1 segundo y 9 minutos.");
  } finally {
    input.dispose();
  }
}
