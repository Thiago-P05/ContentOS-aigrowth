<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

---

# Agentes de IA — ContentOS

La aplicación no incluye un chatbot interno. Los clientes externos consultan datos y pueden crear o editar guiones mediante el MCP remoto en `/mcp`; no pueden publicar contenido ni administrar cuentas.

El panel `/agents` administra exclusivamente el MCP y los agentes automáticos de análisis y transcripción.

### API Keys — regla de independencia

Cada grupo de keys es independiente y NO se comparte:

| Uso | Env var |
|---|---|
| Análisis de contenido | `OPENROUTER_API_KEY_ANALYSIS` |
| Transcripción de reels | `OPENROUTER_API_KEY_TRANSCRIPTION` |
| Análisis de competencia | `OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA` |
| Fallback general | `OPENROUTER_API_KEY` |

No extender la cadena de fallback para que una key cruce entre dominios — genera confusión y fue reverted (ver commit `d2c2e5e`).

## Agentes de sync: `content_analysis` y `content_transcription`

Corren dentro del sync (`src/lib/sync/run-full-sync.ts`) por cada pieza de contenido, en cada corrida. Las guardas anti-gasto son lo único que evita re-pagar OpenRouter por contenido ya procesado — **no relajarlas ni endurecerlas sin entender esto**:

| Guarda | Regla | Dónde |
|---|---|---|
| Reuso de análisis | Insight existente + status `ready`/`fallback` → `reused`. NO exige `videoPotential` | `shouldReuseExistingAnalysis` en `src/lib/content-analysis-agent.ts` |
| Retry de análisis fallido | Cooldown 24h + máx 5 intentos (`attempts` en `rawPayload.analysisError`) → `skipped` | `shouldSkipFailedAnalysis` (mismo archivo) |
| Reuso de transcripción | Existe text asset `transcript` → `reused` | `getReusableTranscriptState` en `src/lib/reel-transcription.ts` |
| Retry de transcripción fallida | Cooldown 24h vía `transcriptionUpdatedAt` → `skipped` | `shouldSkipFailedTranscription` (mismo archivo) |

- Los outcomes `reused`/`skipped` se acumulan en las stats del sync run (metadata de `sync_runs`).
- Backfill de `videoPotential` faltante: `pnpm sync:ai` (`scripts/run-ai-backfill.ts`) — ese es el camino, NO volver a exigir `videoPotential` en la guarda de reuso del sync.
- Items con análisis fallido 5 veces quedan congelados hasta intervención manual (borrar `analysisError` del rawPayload o re-correr `sync:ai`). Es intencional.
- Verificación de salud: dos `pnpm sync:run` consecutivos → la segunda pasada debe mostrar `analysis.attempted: 0` y `transcription.attempted: 0`.

Las funciones de guarda son puras y tienen tests en `src/lib/content-analysis-agent.test.ts` y `src/lib/reel-transcription.test.ts` — cualquier cambio de comportamiento debe pasar por ahí.
