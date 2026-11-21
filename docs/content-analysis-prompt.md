# Prompt global de Análisis de contenido

## Changelog — sin publicar

La instancia tiene un único texto base configurable para el agente de Análisis de contenido. Sólo reemplaza las tres líneas introductorias y se lee al iniciar una nueva generación, después de pasar las guardas de reuso, reintento y claim, y la comprobación de la key. No fuerza reanálisis ni cambia el contrato JSON, la evidencia, el brief por cuenta, las rúbricas o la selección de keys de OpenRouter.

## API

| Método | Ruta | Body |
| --- | --- | --- |
| `GET` | `/api/agents/content-analysis/prompt` | — |
| `PATCH` | `/api/agents/content-analysis/prompt` | JSON `{ "prompt": "Texto base personalizado" }` o `{ "prompt": null }` |

Ambos devuelven `200` con `{ "prompt": string, "isCustomized": boolean }`. `isCustomized` indica si hay un override persistido, incluso si coincide con el texto original. `PATCH` recorta los espacios de los extremos y acepta de 1 a 4000 unidades UTF-16; conserva los saltos de línea internos. `null` restaura el default; una cadena vacía no es un reset. Un body inválido devuelve `400`.

## Seguridad y compatibilidad

- Ambos métodos requieren la sesión del usuario permitido de la instancia. `PATCH` exige además un `Origin` que coincida con `APP_URL`. Las respuestas no se cachean.
- La migración `20261120214731_add_content_analysis_prompt.sql` habilita RLS sin políticas de cliente y revoca los grants de `PUBLIC`, `anon` y `authenticated`. Sólo el backend con `service_role` tiene `SELECT`, `INSERT` y `UPDATE` sobre la tabla. El reset guarda `null`, no usa `DELETE`.
- Si PostgREST no encuentra la tabla (`PGRST205` o `42P01` para esa relación), `GET` y el agente usan la intro por defecto. `PATCH`, incluso con `null`, responde `503` hasta que la tabla esté disponible. Otros errores, como permisos insuficientes o fallas de conexión, no se tratan como un default.
- El texto efectivo se envía a OpenRouter como parte del prompt, y forma parte de la traza si Langfuse está habilitado. No pegues secretos en esta configuración.

Para revisar permisos y reset en un stack **local** con la migración aplicada, usá `supabase test db supabase/tests/content_analysis_prompt_rls_test.sql` (CLI v3; no usar `--remote`).
