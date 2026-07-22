<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

---

# Agentes de IA — ContentOS

## Agente activo: `content_assistant`

Chatbot accesible en `/ask-ai`. Genera ideas, ángulos, guiones y copy para Reels, TikToks y carruseles usando los datos reales del usuario.

### Configuración

| Campo | Valor |
|---|---|
| ID | `content_assistant` |
| Ruta | `/ask-ai` |
| Plataforma default | `instagram` |
| Provider | `anthropic` (hardcodeado, sin selector) |
| Modelo default | `anthropic/claude-sonnet-4.6` (env: `CONTENT_ASSISTANT_CLAUDE_MODEL`) |
| API Key env | `CONTENT_ASSISTANT_ANTHROPIC_API_KEY` → fallback `OPENROUTER_API_KEY` |
| Gateway | OpenRouter (`OPENROUTER_BASE_URL`) |

### Archivos relevantes

```
src/lib/agents/
  definitions.ts                    # Registro de agentes (AGENT_DEFINITIONS)
  prompts/content-assistant.ts      # System prompt — editar aquí para cambiar comportamiento
  chat.ts                           # buildAgentPromptParts, buildAgentContext, normalizeAgentUsage
  model-options.ts                  # ContentAssistantModelKey: "xai" | "openai" | "anthropic"

src/app/
  ask-ai/page.tsx                   # UI del chatbot (cliente)
  api/agents/
    threads/route.ts                # GET/POST threads
    threads/[id]/route.ts           # DELETE thread
    threads/[id]/messages/route.ts  # GET messages · POST (send + AI response)
```

### System prompt

Ubicación: `src/lib/agents/prompts/content-assistant.ts`

El prompt define dos modos:
- **MODO IDEAS** (`/ideas`): genera 5 ángulos con hook, insight y desarrollo psicológico
- **MODO GUION/COPY** (`/guion`): guion completo con estructura Hook→Problema→Píldora Mágica→Prueba Social→CTA

Regla: responde **siempre en Markdown**. El componente `MarkdownMessage` renderiza: `##` headers, **bold**, *italic*, `inline code`, code blocks (```), listas `-` y `1.`, separadores `---`.

### Flujo de envío (ask-ai/page.tsx)

```
Usuario envía mensaje
  → setChatStarted(true)           # UI cambia a chat mode inmediatamente
  → Si no hay thread: POST /api/agents/threads
      → skipNextThreadFetchRef.current = threadId  # evita race condition
      → router.replace('/ask-ai?thread=...')
  → setMessages([optimisticUser, optimisticAssistant])
  → POST /api/agents/threads/{id}/messages
      body: { content, provider: "anthropic", modelKey: "anthropic" }
  → setMessages(payload.messages)  # reemplaza optimistas con reales
```

**Race condition resuelta**: el `useEffect` que escucha `requestedThreadId` verifica `skipNextThreadFetchRef` antes de hacer fetch. Si el thread acaba de crearse en esta sesión, saltea el fetch para no pisar los mensajes optimistas.

### Contexto que recibe el agente

`buildAgentContext` en `chat.ts` inyecta en el prompt:
- Brief del negocio (connection brief del usuario)
- Contenido de los últimos 30 días con métricas reales
- Plataforma y conexión activa

### Agregar un nuevo agente

1. Agregar definición en `src/lib/agents/definitions.ts`
2. Crear system prompt en `src/lib/agents/prompts/`
3. Agregar el tipo en `AgentType` en `src/lib/types.ts`
4. El API route `threads/[id]/messages/route.ts` ya maneja múltiples agentes vía `resolveAgentModel`

### API Keys — regla de independencia

Cada grupo de keys es independiente y NO se comparte:

| Uso | Env var |
|---|---|
| Chatbot (Ask AI) | `CONTENT_ASSISTANT_ANTHROPIC_API_KEY` |
| Análisis de contenido | `OPENROUTER_API_KEY_ANALYSIS` |
| Transcripción de reels | `OPENROUTER_API_KEY_TRANSCRIPTION` |
| Análisis de competencia | `OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA` |
| Fallback general | `OPENROUTER_API_KEY` |

No extender la cadena de fallback para que una key cruce entre dominios — genera confusión y fue reverted (ver commit `d2c2e5e`).
