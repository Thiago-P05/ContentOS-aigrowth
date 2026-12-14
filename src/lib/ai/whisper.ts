import { env } from "@/lib/env";
import type { OpenRouterAgentConfig } from "./legacy-openrouter-config";

const formats = new Map([
  ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"], ["audio/mp4", "m4a"], ["audio/x-m4a", "m4a"],
  ["audio/wav", "wav"], ["audio/x-wav", "wav"], ["audio/flac", "flac"], ["audio/aac", "aac"],
  ["audio/ogg", "ogg"], ["audio/webm", "webm"],
]);

export async function extractSpeechAudio(bytes: Buffer, mime: string) {
  const format = formats.get(mime);
  if (format) return { format, data: bytes.toString("base64") };

  // Copy the compressed audio track, not the video, without native binaries or a decoder.
  const { Input, BufferSource, MP4, QTFF, WEBM, Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, Conversion } =
    await import("mediabunny");
  const input = new Input({ source: new BufferSource(bytes), formats: [MP4, QTFF, WEBM] });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error();
    const codec = await track.getCodec();
    if (codec !== "aac" && codec !== "opus" && codec !== "vorbis") throw new Error();
    const output = new Output({
      format: codec === "aac" ? new Mp4OutputFormat() : new WebMOutputFormat(),
      target: new BufferTarget(),
    });
    const job = await Conversion.init({ input, output, tracks: "primary", video: { discard: true }, tags: {} });
    if (!job.isValid) throw new Error();
    await job.execute();
    const buffer = output.target.buffer;
    if (!buffer?.byteLength) throw new Error();
    return { format: codec === "aac" ? "m4a" : "webm", data: Buffer.from(buffer).toString("base64") };
  } catch {
    throw new Error("No se pudo extraer una pista de audio compatible del video para Whisper.");
  } finally {
    input.dispose();
  }
}

export function transcriptionFailure(status?: number) {
  const reason: Record<number, string> = {
    400: "Solicitud o formato no admitido", 401: "Credencial de transcripción inválida",
    402: "Créditos insuficientes", 403: "Acceso denegado", 404: "Modelo o ruta no disponible",
    413: "Archivo demasiado grande", 415: "Formato no admitido", 422: "Audio o video no procesable",
    429: "Límite de solicitudes alcanzado",
  };
  return new Error(status && Number.isInteger(status) && status >= 400 && status <= 599
    ? `OpenRouter (HTTP ${status}): ${reason[status] ?? "Error del proveedor"}.`
    : "La solicitud de transcripcion a OpenRouter fallo.");
}

export async function transcribeTabAudio(bytes: Buffer, config: OpenRouterAgentConfig) {
  const key = config.apiKey || env.OPENROUTER_API_KEY_TRANSCRIPTION || env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OpenRouter no esta configurado para transcripcion.");
  return transcribeWhisper(config, key, { format: "webm", data: bytes.toString("base64") }, 240_000);
}

export async function transcribeWhisper(
  config: OpenRouterAgentConfig,
  apiKey: string,
  inputAudio: { format: string; data: string },
  timeout: number,
) {
  const base = config.apiKey || config.explicitModel ? "https://openrouter.ai/api/v1" : env.OPENROUTER_BASE_URL;
  const response = await fetch(base.replace(/\/+$/, "") + "/audio/transcriptions", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey, "X-OpenRouter-Title": "ContentOS" },
    body: JSON.stringify({ model: config.model, input_audio: inputAudio }),
  }).catch(() => { throw transcriptionFailure(); });
  if (!response.ok) throw transcriptionFailure(response.status);
  const result = await response.json().catch(() => null);
  if (typeof result?.text !== "string") throw new Error("OpenRouter no devolvió texto de transcripción.");
  return result.text;
}
