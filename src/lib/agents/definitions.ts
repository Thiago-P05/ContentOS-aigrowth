import type { AgentDefinition, AgentType } from "@/lib/types";
import { CONTENT_ASSISTANT_PROMPT } from "@/lib/agents/prompts/content-assistant";

export const AGENT_DEFINITIONS: AgentDefinition[] = [
  {
    id: "content_assistant",
    name: "Asistente de Contenido",
    description: "Ideas, angulos, guiones y copy para Reels, TikToks y carruseles. Usa tus datos reales para recomendaciones basadas en lo que ya funciono.",
    enabled: true,
    path: "/ask-ai",
    defaultPlatform: "instagram",
    simpleSystemPrompt: CONTENT_ASSISTANT_PROMPT,
  },
];

export function getAgentDefinition(agentType: AgentType) {
  return AGENT_DEFINITIONS.find((agent) => agent.id === agentType) ?? AGENT_DEFINITIONS[0]!;
}

export function getEnabledAgents() {
  return AGENT_DEFINITIONS.filter((agent) => agent.enabled && !agent.hidden);
}

export function isAgentType(value: string): value is AgentType {
  return AGENT_DEFINITIONS.some((agent) => agent.id === value);
}
