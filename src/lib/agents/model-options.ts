export type ContentAssistantModelKey = "xai" | "openai" | "anthropic";

export type ContentAssistantModelOption = {
  id: ContentAssistantModelKey;
  company: "xAI" | "OpenAI" | "Anthropic";
  provider: "xai" | "openai" | "anthropic";
};

export const CONTENT_ASSISTANT_MODEL_OPTIONS = [
  {
    id: "xai",
    company: "xAI",
    provider: "xai",
  },
  {
    id: "openai",
    company: "OpenAI",
    provider: "openai",
  },
  {
    id: "anthropic",
    company: "Anthropic",
    provider: "anthropic",
  },
] as const satisfies readonly ContentAssistantModelOption[];

export function isContentAssistantModelKey(value: unknown): value is ContentAssistantModelKey {
  return CONTENT_ASSISTANT_MODEL_OPTIONS.some((option) => option.id === value);
}

export function getContentAssistantModelOption(value: ContentAssistantModelKey) {
  return CONTENT_ASSISTANT_MODEL_OPTIONS.find((option) => option.id === value) ?? CONTENT_ASSISTANT_MODEL_OPTIONS[1];
}
