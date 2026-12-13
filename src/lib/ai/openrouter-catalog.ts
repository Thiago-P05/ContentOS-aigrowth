export type OpenRouterModelOption = { id: string; name: string };
export const MAX_OPENROUTER_MODEL_ID_LENGTH = 256;
export type OpenRouterCatalog = {
  analysis: OpenRouterModelOption[];
  transcription: OpenRouterModelOption[];
};

/** Only advertise models whose public metadata proves compatibility with our requests. */
export function normalizeOpenRouterCatalog(payload: unknown): OpenRouterCatalog {
  if (!payload || typeof payload !== "object" ||
      !Array.isArray((payload as { data?: unknown }).data)) {
    throw new Error("Invalid model catalog");
  }
  const lists = { analysis: new Map<string, OpenRouterModelOption>(), transcription: new Map<string, OpenRouterModelOption>() };
  for (const raw of (payload as { data: unknown[] }).data) {
    if (!raw || typeof raw !== "object") continue;
    const model = raw as Record<string, unknown>;
    const architecture = model.architecture as Record<string, unknown> | null;
    if (typeof model.id !== "string" || !model.id.trim() || model.id !== model.id.trim() ||
        model.id.length > MAX_OPENROUTER_MODEL_ID_LENGTH ||
        typeof model.name !== "string" || !model.name.trim() ||
        !architecture || typeof architecture !== "object") continue;
    const inputs = architecture.input_modalities;
    const outputs = architecture.output_modalities;
    const endpoints = model.endpoints;
    if (!Array.isArray(inputs) || !Array.isArray(outputs) || !outputs.includes("text") ||
        !Array.isArray(endpoints) || !endpoints.includes("/api/v1/chat/completions")) continue;
    const option = { id: model.id, name: model.name.trim() };
    if (["text", "video", "audio"].every((input) => inputs.includes(input))) {
      lists.transcription.set(option.id, option);
      if (inputs.includes("image") && Array.isArray(model.supported_parameters) &&
          model.supported_parameters.includes("response_format")) {
        lists.analysis.set(option.id, option);
      }
    }
  }
  const sort = (items: Map<string, OpenRouterModelOption>) =>
    [...items.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { analysis: sort(lists.analysis), transcription: sort(lists.transcription) };
}

export function isWhisperModel(id: string) {
  return /^openai\/whisper-(?:1|large-v3(?:-turbo)?)$/.test(id);
}

async function fetchCatalog(path: string) {
  const response = await fetch("https://openrouter.ai/api/v1/" + path, {
    method: "GET",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Model catalog unavailable");
  return response.json();
}

export async function getOpenRouterCatalog(): Promise<OpenRouterCatalog> {
  const [chat, speech] = await Promise.all([
    fetchCatalog("models"), fetchCatalog("audio/transcriptions/models").catch(() => null),
  ]);
  const catalog = normalizeOpenRouterCatalog(chat);
  if (Array.isArray(speech?.data)) {
    for (const model of speech.data) {
      if (typeof model?.id !== "string" || !isWhisperModel(model.id) || typeof model.name !== "string") continue;
      if (!catalog.transcription.some(option => option.id === model.id)) {
        catalog.transcription.push({ id: model.id, name: model.name });
      }
    }
    catalog.transcription.sort((a, b) => a.name.localeCompare(b.name));
  }
  return catalog;
}
