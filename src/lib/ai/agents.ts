import type { AgentDefinition, AgentType } from "@/lib/types";
import { BRAINSTORMER_AGENT_PROMPT } from "@/lib/ai/prompts/agent-brainstormer";
import { COPYWRITING_AGENT_PROMPT } from "@/lib/ai/prompts/agent-copywriting";
import { DESIGNER_AGENT_PROMPT } from "@/lib/ai/prompts/agent-designer";

export const AGENT_DEFINITIONS: AgentDefinition[] = [
  {
    id: "brainstormer",
    name: "Brainstormer",
    description: "Lluvia de ideas, angulos, temas y hooks.",
    enabled: true,
    defaultPlatform: "instagram",
    simpleSystemPrompt: BRAINSTORMER_AGENT_PROMPT,
  },
  {
    id: "copywriting",
    name: "Copywriting",
    description: "Copy, estructura, guiones simples y feedback.",
    enabled: true,
    defaultPlatform: "instagram",
    simpleSystemPrompt: COPYWRITING_AGENT_PROMPT,
  },
  {
    id: "designer",
    name: "Designer",
    description: "Creador de carruseles y estructuras visuales.",
    enabled: true,
    defaultPlatform: "instagram",
    simpleSystemPrompt: DESIGNER_AGENT_PROMPT,
  },
  {
    id: "video_editor",
    name: "Video Editor",
    description: "Ideas de edicion y mejoras para videos.",
    enabled: false,
    defaultPlatform: "instagram",
    simpleSystemPrompt: "Sos Video Editor.",
  },
];

export function getAgentDefinition(agentType: AgentType) {
  return AGENT_DEFINITIONS.find((agent) => agent.id === agentType) ?? AGENT_DEFINITIONS[1]!;
}

export function getEnabledAgents() {
  return AGENT_DEFINITIONS.filter((agent) => agent.enabled);
}

export function isAgentType(value: string): value is AgentType {
  return AGENT_DEFINITIONS.some((agent) => agent.id === value);
}
