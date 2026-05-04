import { describe, expect, it } from "vitest";
import {
  CONTENT_ASSISTANT_COMMANDS,
  detectContentAssistantCommand,
  getContentAssistantCommandGuide,
} from "@/lib/agents/commands";

describe("agent commands", () => {
  it("detecta comandos del content assistant desde el input del usuario", () => {
    expect(detectContentAssistantCommand("/ideas automatizacion")?.mode).toBe("ideas");
    expect(detectContentAssistantCommand("quiero ideas")).toBeNull();
    expect(detectContentAssistantCommand("/desconocido")).toBeNull();
  });

  it("genera una guia de comandos consistente para el system prompt", () => {
    const guide = getContentAssistantCommandGuide();

    for (const command of CONTENT_ASSISTANT_COMMANDS) {
      expect(guide).toContain(command.command);
      expect(guide).toContain(command.outputFormat);
    }
  });
});
