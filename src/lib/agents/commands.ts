import type { AgentType } from "@/lib/types";

export type AgentCommandMode = "ideas" | "script_copy" | "feedback" | "analysis";

export type AgentCommandDefinition = {
  command: `/${string}`;
  agentType: AgentType;
  mode: AgentCommandMode;
  label: string;
  description: string;
  expectedInput: string;
  outputFormat: string;
};

export const CONTENT_ASSISTANT_COMMANDS = [
  {
    command: "/ideas",
    agentType: "content_assistant",
    mode: "ideas",
    label: "Explorar ideas",
    description: "Genera angulos virales, hooks y enfoques creativos para nuevo contenido.",
    expectedInput: "Un tema, nicho, dolor del cliente o pieza de contenido de referencia.",
    outputFormat: "5 angulos completos con target, insight, hook verbal, desarrollo y hook visual.",
  },
  {
    command: "/guion",
    agentType: "content_assistant",
    mode: "script_copy",
    label: "Bajar un guion",
    description: "Convierte un tema o angulo en un guion/copy listo para ejecutar.",
    expectedInput: "Un tema, angulo, objetivo del video o referencia de contenido.",
    outputFormat: "Hook, problema, pildora magica, prueba social y CTA en lineas cortas.",
  },
  {
    command: "/feedback",
    agentType: "content_assistant",
    mode: "feedback",
    label: "Pedir feedback",
    description: "Audita una idea, guion, caption o pieza existente contra los principios del agente.",
    expectedInput: "Texto del contenido o descripcion clara de la pieza a revisar.",
    outputFormat: "Diagnostico directo, riesgos, mejoras concretas y version corregida si aplica.",
  },
  {
    command: "/analisis",
    agentType: "content_assistant",
    mode: "analysis",
    label: "Analizar contenido",
    description: "Analiza rendimiento reciente usando metricas, transcripciones y analisis IA disponibles.",
    expectedInput: "Una pregunta de rendimiento, una pieza concreta o nada si quiere panorama general.",
    outputFormat: "Hallazgos basados en datos, patrones, hipotesis y acciones priorizadas.",
  },
] as const satisfies readonly AgentCommandDefinition[];

export type ContentAssistantCommand = (typeof CONTENT_ASSISTANT_COMMANDS)[number];

export function getContentAssistantCommandGuide() {
  return [
    "## COMANDOS DISPONIBLES",
    ...CONTENT_ASSISTANT_COMMANDS.map((item) =>
      [
        `- **${item.command} [input]** -> ${item.description}`,
        `  Modo: ${item.mode}.`,
        `  Input esperado: ${item.expectedInput}`,
        `  Formato de salida: ${item.outputFormat}`,
      ].join("\n"),
    ),
  ].join("\n");
}

export function detectContentAssistantCommand(input: string) {
  const match = /^\/([a-z_/-]+)/i.exec(input.trim());
  if (!match) {
    return null;
  }

  const command = `/${match[1].toLowerCase()}`;
  return CONTENT_ASSISTANT_COMMANDS.find((item) => item.command === command) ?? null;
}
