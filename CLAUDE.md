# ContentOS — AI Growth Dashboard

Next.js 15 full-stack dashboard para análisis y gestión de contenido de redes sociales (Instagram, TikTok). Incluye sincronización de métricas, agentes de IA y chatbot.

## Stack

- **Framework**: Next.js 15 (App Router) · TypeScript
- **CSS**: Tailwind CSS v4 (`@import "tailwindcss"` — no `tailwind.config.ts`)
- **DB**: Supabase (Postgres + Auth)
- **Cache/Rate limit**: Upstash Redis
- **AI**: OpenRouter (Anthropic Claude, xAI Grok, OpenAI GPT) · Google Gemini
- **Observability**: Langfuse
- **Runtime**: Node.js (no Edge runtime)

## Comandos

```bash
pnpm dev              # dev server
pnpm build            # production build
pnpm typecheck        # tsc --noEmit (sin output = OK)
pnpm test             # vitest run --coverage
pnpm lint             # eslint
pnpm sync:run         # sync completo de datos
pnpm sync:dashboard   # sync solo dashboard
pnpm sync:ai          # backfill de análisis AI
```

## Estructura clave

```
src/
  app/
    ask-ai/           # Chatbot Mimir AI (content_assistant)
    dashboard/        # Métricas principales
    audience/         # Seguidores y audiencia
    content/          # Biblioteca de contenido
    agents/           # Vista de agentes
    api/
      agents/         # POST threads, GET/POST messages
      sync/           # Endpoints de sincronización
      oauth/          # Instagram/TikTok OAuth
  components/
    app-shell.tsx     # Layout principal (sidebar + header)
    markdown-message.tsx  # Renderer de markdown para el chat
    ui/
      ai-prompt-box.tsx       # Input del chat (PromptInputBox)
      animated-ai-chat.tsx    # Welcome screen del chat
      ruixen-moon-chat.tsx    # Chat view activo
  lib/
    agents/
      chat.ts                 # Lógica core de agentes (buildAgentPromptParts, etc.)
      definitions.ts          # Registro de agentes disponibles
      model-options.ts        # ContentAssistantModelKey: xai | openai | anthropic
      prompts/
        content-assistant.ts  # System prompt del chatbot
    env.ts                    # Validación de env vars con Zod
    supabase/                 # Repository pattern (queries, mappers)
    sync/                     # Sincronización de plataformas
```

## App Shell Layout

```
h-screen flex overflow-hidden
├── Sidebar (w-[200px], lg:flex, colapsable)
└── flex flex-col flex-1 overflow-hidden
    ├── Header h-14 (3.5rem) — solo toggle sidebar
    └── Main flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8
        └── .ds-page {children}
```

**Importante para páginas full-height** (como Ask AI): usar negative margins para cancelar el padding del main:
```tsx
<div className="-mx-4 -my-5 sm:-mx-6 sm:-my-6 xl:-mx-8 xl:-my-8">
```
Y altura: `h-[calc(100vh-3.5rem)]` (descuenta el header de 3.5rem/56px).

## Variables de entorno críticas

```bash
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
CONNECTION_ENCRYPTION_SECRET   # o AUTH_SECRET como fallback
AUTH_USERNAME / AUTH_PASSWORD / AUTH_SECRET

# AI por función (independientes — no compartir entre agentes)
OPENROUTER_API_KEY_ANALYSIS          # análisis de contenido
OPENROUTER_API_KEY_TRANSCRIPTION     # transcripción de reels
CONTENT_ASSISTANT_ANTHROPIC_API_KEY  # chatbot Ask AI (Anthropic vía OpenRouter)

# Modelos configurables
CONTENT_ASSISTANT_CLAUDE_MODEL       # default: anthropic/claude-sonnet-4.6
CONTENT_ASSISTANT_GROK_MODEL         # default: x-ai/grok-4.1-fast
CONTENT_ASSISTANT_OPENAI_MODEL       # default: openai/gpt-5-mini
```

**Regla de las API keys**: cada grupo de env vars es independiente. Las keys de análisis/transcripción NO se reutilizan para el chatbot y viceversa.

## Gotchas / Convenciones

### Tailwind v4 y CSS Cascade Layers
Las reglas de `globals.css` fuera de `@layer` tienen mayor prioridad que los utilities de Tailwind. El foco global (`textarea:focus-visible`) está en `@layer base` para que `focus-visible:outline-none` de Tailwind pueda sobreescribirlo.

### Ask AI — flujo de envío
El chatbot usa `skipNextThreadFetchRef` + estado `chatStarted` para evitar el race condition entre la creación del thread y el `useEffect` que escucha `requestedThreadId`. No agregar fetch de mensajes en el efecto sin checar el ref primero.

### API Keys de Content Assistant
El chatbot (`ask-ai`) siempre usa `provider: "anthropic"` y `modelKey: "anthropic"` hardcodeados. El selector de modelos fue removido. `CONTENT_ASSISTANT_ANTHROPIC_API_KEY` con fallback a `OPENROUTER_API_KEY`.

### Métricas de seguidores
La métrica `follows` (seguidores ganados) usa `follower_count` daily data, no `follows_and_unfollows`. Ver commits `18e8328` y `1e37517` para contexto.

### Branch activo
`contentOS-dashboard-v2` → deploy a Vercel automático en cada push.
