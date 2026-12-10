# Release 0.1.2 — ContentOS VPS

**Fecha:** 2026-12-09
**Producto:** ContentOS
**Rama:** `fix/script-publications-vps` (se integra a la línea VPS)
**Commit base del paquete:** `2ca913f` (0.1.1-VPS)
**Commit de release:** el commit de esta revisión; se registra al publicar. Completar antes de firmar.
**Tag:** `v0.1.2-vps` — **todavía no creado**. No instalar una revisión sin tag y sin este documento firmado.
**Estado:** experimental / fresh-only.

## 1. Alcance

Porta a la línea VPS los tres cambios confirmados de la rama Vercel
`fix/vercel-script-publications` (`aa86fec`, base `07a20a4`), preservando el MCP
0.1.1, la migración `standalone_publications` y el panel de publicación del
calendario.

Incluye:

- **Vínculos N:N entre guiones y piezas publicadas.** La migración
  `20261209215901_content_item_script_links.sql` crea
  `public.content_item_scripts` (un guion puede vincularse a varias piezas; cada
  pieza conserva como máximo un guion), hace backfill de
  `content_scripts.source_content_item_id` y reemplaza/agrega RPCs atómicas
  solo para `service_role`. La columna singular queda como legado de rollback,
  no como fuente de lectura.
- **Calendario solo de piezas publicadas.** La grilla indexa exclusivamente por
  `publishedAt`; se quitaron tarjetas, arrastre y drawer de guiones. Se
  conservan el botón y el diálogo **Publicar** (`CalendarPublishAction`) y el
  provider `CalendarScriptsProvider` que alimenta el selector de guiones del
  diálogo.
- **Biblioteca con formatos reales de guion.** El formato de contenido sugiere
  todos los formatos presentes en los guiones (incluida Animación si existe en
  los datos), deduplica sin perder mayúsculas y acepta texto libre. El selector
  de guion ofrece todos los guiones, no solo los asociados a la pieza actual.
- **Contratos MCP.** `create_script`/`update_script` aceptan
  `sourceContentItemId` para agregar un vínculo sin borrar los demás; las
  respuestas incluyen `sourceContentItemIds` y conservan el alias singular
  cuando hay un único vínculo. El MCP de 0.1.1 (OAuth Server, hook, JWKS,
  clientes privados) no se modifica en su flujo de autenticación.
- **Paginación y errores accionables.** Las lecturas de piezas, guiones y
  vínculos avanzan por la longitud real de cada página, no por `Max Rows`. Si
  falta la migración, la app responde con un error que indica el archivo y
  `notify pgrst, 'reload schema'`.
- **Bootstrap 44 migraciones.** `deploy/bootstrap-fresh.py` incluye la migración
  nueva y conserva la de MCP. `package.json` pasa a `0.1.2`.

No incluye:

- tag, deploy, migración remota ni cambios en una base real;
- upgrade soportado desde 0.1.0/0.1.1 ni cambio del pin de Supabase;
- prueba E2E del flujo OAuth/consentimiento/JWKS/`list_connections` en un VPS;
- Dynamic Client Registration, UI de administración de clientes, SMTP real,
  backup/restore validado ni alta disponibilidad.

## 2. Requisitos e instalación

Los requisitos no cambian respecto de 0.1.1: Linux con Docker Engine y Compose
>= 2.24.4, Python 3 estándar, dos DNS públicos, TCP 80/443 (UDP 443 opcional) y
pin de Supabase `a2e41ea71b65622ee64fc7a6e08030beea6e435d`.

Para una instalación **fresh**, el orden es el de [README.md](README.md) y
[deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md):

1. Clonar con LF y verificar el tag/commit/versión `0.1.2`.
2. `setup.py init`, `check-mounts`, `check-ports` y arranque de Supabase.
3. **`setup.py auth-keys`** y verificación de JWKS.
4. **Bootstrap fresco de 44 migraciones**, incluidas
   `20261209160000_mcp_oauth_hook.sql` y
   `20261209215901_content_item_script_links.sql`.
5. `setup.py owner`, `setup.py app` y arranque de la app.
6. `setup.py mcp`, `setup.py mcp-client` y verificación del flujo MCP.

No ejecutes `bootstrap-fresh.py` sobre una base con datos ni uses `supabase db
push` a ciegas. El bootstrap no escribe el historial de migraciones.

## 3. Migración sobre una base 0.1.1 existente

No es un upgrade soportado. Si el dueño decide aplicar solo la migración de
vínculos, seguí la ventana de mantenimiento de
[docs/OPERATIONS.md](docs/OPERATIONS.md#71-migración-de-vínculos-nn-de-guiones-012):
backup verificado, app/tick/MCP pausados, preflight que aborta si la tabla ya
existe, `psql --single-transaction` con el archivo
`20261209215901_content_item_script_links.sql`, `notify pgrst, 'reload
schema'` y el chequeo de mismatch **antes** de reanudar escrituras. La migración
se ejecuta una sola vez y no es idempotente.

## 4. Verificación local

Estos controles se ejecutaron en el checkout de trabajo, **no en un VPS ni contra
Supabase real**. El harness de navegador usa Chromium/Playwright offline y no
inicia un servidor.

| Control | Comando | Resultado |
|---|---|---|
| Suite completa | `pnpm test` | **OK**: 161 archivos, 2162 tests, 0 fallos (coverage v8 habilitado). |
| Typecheck | `pnpm typecheck` | **OK**: `tsc --noEmit` sin errores. |
| Build de producción | `pnpm build` con las envs dummy de CI | **OK**: Next.js 16.5.1, 25 páginas; aparecen los mensajes no fatales `[workspaces] page load failed: SecurityError` ya conocidos de 0.1.1. |
| Tests self-hosted | `python -m unittest discover -s deploy/self-hosted -p test_setup.py` | **OK**: 20 tests, 1 skip POSIX, 0 fallos. |
| Bootstrap en copia LF | `deploy/bootstrap-fresh.py` sobre `git checkout-index` con LF | **OK**: 44 migraciones, guarda `FRESH ONLY`, `content_item_scripts` y `custom_access_token_hook` presentes, SQL sin CR. |
| Harness Calendario | `node src/components/calendar/calendar-browser-harness.cjs` | **OK**: solo videos sincronizados, guion con fecha oculto, 186 opciones del selector, foco/teclado y diálogo Publicar. |
| Harness Guiones | `node src/components/scripts/scripts-list-browser-harness.cjs` | **OK**: tabla/Kanban, filtros, vínculos múltiples, desvincular, recarga, bulk y estados. |
| Whitespace | `git diff --check` | **OK**: sin errores. |

También se corrigió una aserción previa del harness de Guiones que esperaba un
guion de Instagram/TikTok al filtrar YouTube; ahora prueba YouTube + búsqueda
con `Tutorial largo`, que es el comportamiento real del filtro combinado.

No se ejecutó Docker, Supabase remoto, OAuth real, consentimiento, JWKS emitido
por Auth, refresh, `list_connections`, SMTP, publicación ni restore. Cualquier
resultado fallido se documenta; no se marca como aprobado.

## 5. Limitaciones

- **MCP no probado E2E.** Se conserva la implementación de 0.1.1; el flujo real
  requiere Docker/VPS y un cliente MCP.
- **Sin upgrade.** 0.1.2 es fresh-only. La migración de vínculos es una ventana
  de mantenimiento documentada, no una ruta de actualización general.
- **La migración nueva no se aplicó contra una base real** en esta unidad; el SQL
  se revisó y se incluyó en el bootstrap, pero falta la prueba en Postgres.
- **El calendario ya no planifica guiones.** La fecha de un guion se edita en
  Guiones; el calendario solo muestra piezas publicadas y el diálogo Publicar.
- **Sin HA, sin backup automático gestionado y sin SMTP funcional por defecto.**

## 6. Artefactos

- `README.md`: guía de instalación VPS 0.1.2.
- `deploy/self-hosted/README.md`, `deploy/self-hosted/STATUS.md` y
  `deploy/self-hosted/MCP.md`: guía, estado y runbook MCP con bootstrap 44.
- `docs/OPERATIONS.md`: migración de vínculos, backup, restore y rotación.
- `docs/OWNER-HANDOFF.md`: entrega y firma.
- `CHANGELOG.md`: cambios de 0.1.2.
- `RELEASE-0.1.1.md` y `RELEASE-0.1.0.md`: releases históricas.
