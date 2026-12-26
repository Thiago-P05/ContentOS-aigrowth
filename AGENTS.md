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

El análisis corre dentro del full sync (`src/lib/sync/run-full-sync.ts`) por cada pieza de contenido. La transcripción NO corre en ese loop: con el interruptor Transcripción de la cuenta activado, se transcriben TODOS los videos elegibles sin transcript (incluido el histórico), con independencia del análisis.

- Selección: `src/lib/sync/run-pending-transcriptions.ts` (cuenta activa con interruptor + `isAutomaticTranscriptionEligible` + sin transcript propio ni vinculado + menos de 5 intentos automáticos). La única marca en `raw_payload` es el contador `transcriptionAttempts`, que el upsert del sync conserva.
- En la app la ejecuta el workflow `src/workflows/transcribe-pending.ts` (Vercel Workflows): un solo run activo, un step por video, `maxRetries = 0` en el step pago. Entre steps solo viajan ids y resultados: nunca credenciales ni textos.
- Disparadores (`start()` sin esperar, `src/lib/sync/trigger-transcriptions.ts`): sync de dashboard programado o manual correcto, full sync correcto e interruptor apagado → encendido. El sync de dashboard no ejecuta IA dentro del request.
- CLI: `pnpm sync:run` transcribe en el propio proceso (no hay runtime de Workflow fuera de Next); `scripts/run-dashboard-sync.ts` no transcribe.
- YouTube: máximo 20 videos por día en cuentas con permiso de subtítulos oficiales (250 unidades de cuota cada uno). Máximo 500 videos por run; el resto sigue en el próximo disparo.
- La ruta automática usa subtítulos oficiales, fuente de TikTok y URL pública de YouTube con Gemini; nunca captura de audio de pestaña.
- De YouTube solo se transcriben solos los videos públicos con duración conocida de hasta 5 minutos (categoría `short`); la regla se vuelve a comprobar dentro del step pago. Ocultos, no públicos, largos o sin duración quedan para el botón manual, que no cambia.

Las guardas anti-gasto son lo único que evita re-pagar OpenRouter por contenido ya procesado — **no relajarlas ni endurecerlas sin entender esto**:

| Guarda | Regla | Dónde |
|---|---|---|
| Reuso de análisis | Insight existente + status `ready`/`fallback` → `reused`. NO exige `videoPotential` | `shouldReuseExistingAnalysis` en `src/lib/content-analysis-agent.ts` |
| Retry de análisis fallido | Cooldown 24h + máx 5 intentos (`attempts` en `rawPayload.analysisError`) → `skipped` | `shouldSkipFailedAnalysis` (mismo archivo) |
| Reuso de transcripción | Existe text asset `transcript` → `reused` | `getReusableTranscriptState` en `src/lib/reel-transcription.ts` |
| Retry de transcripción fallida | Cooldown 24h vía `transcriptionUpdatedAt` → `skipped`; vencido, se reintenta solo | `shouldSkipFailedTranscription` (mismo archivo) |
| Tope de intentos automáticos | Máx 5 sin éxito (`rawPayload.transcriptionAttempts`) → `skipped`. Se suma al reclamar, así un intento cortado también cuenta; el éxito lo borra. No cuenta "sin fuente disponible" (no gasta). El botón manual no tiene tope ni suma | `getAutomaticTranscriptionAttempts` (mismo archivo) |
| Transcripción en curso | Claim antes de gastar, condicionado al estado y a `transcriptionUpdatedAt` leídos; `processing` se retoma recién con el lease vencido (15 min) | `claimContentTranscriptionProcessing` |

- Los outcomes de análisis se acumulan en la metadata de `sync_runs`; los de transcripción se ven en la salida del CLI o en los runs de Workflows.
- Backfill de `videoPotential` faltante: `pnpm sync:ai` (`scripts/run-ai-backfill.ts`) — ese es el camino, NO volver a exigir `videoPotential` en la guarda de reuso del sync.
- Items con análisis fallido 5 veces quedan congelados hasta intervención manual (borrar `analysisError` del rawPayload o re-correr `sync:ai`). Es intencional.
- Videos con 5 intentos automáticos de transcripción quedan fuera de la ruta automática hasta que el botón manual tenga éxito (o se borre `transcriptionAttempts`). Es intencional.
- Verificación de salud: dos `pnpm sync:run` consecutivos → la segunda pasada debe mostrar `analysis.attempted: 0` y `transcription.attempted: 0` (salvo que la primera haya dejado backlog por el tope de 500 videos).

Las funciones de guarda son puras y tienen tests en `src/lib/content-analysis-agent.test.ts` y `src/lib/reel-transcription.test.ts` — cualquier cambio de comportamiento debe pasar por ahí.
