# Changelog

Todos los cambios relevantes de ContentOS se documentan en este archivo.
El formato sigue una variante simple de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
La versión usa [SemVer](https://semver.org/lang/es/).

## 0.1.2 — 2026-12-09

Release de funcionalidad sobre la línea VPS 0.1.1: vínculos N:N entre guiones y piezas publicadas, calendario limitado a piezas publicadas y formatos de guion en la Biblioteca. Sigue siendo **fresh-only** y experimental; no hay tag ni deploy en esta unidad.

### Agregado

- Migración `20261209215901_content_item_script_links.sql`: tabla puente `public.content_item_scripts` (un guion puede vincularse a varias piezas; cada pieza conserva como máximo un guion), backfill desde `content_scripts.source_content_item_id` y RPCs atómicas solo para `service_role` para crear, editar y reemplazar vínculos. La columna singular queda como legado de rollback, no como fuente de lectura.
- El bootstrap fresco pasa a **44 migraciones** e incluye la migración de vínculos; el conteo de 0.1.0 (42) y 0.1.1 (43) queda como hecho histórico.
- Paginación explícita en las lecturas de piezas y guiones (avanza por la longitud real de cada página, no por `Max Rows`) y errores accionables cuando falta la migración.
- MCP: `create_script`/`update_script` mantienen `sourceContentItemId` como entrada para agregar un vínculo sin borrar los demás; las respuestas incluyen `sourceContentItemIds` y conservan el alias singular cuando hay un único vínculo.
- Editor de guiones y Biblioteca: selectores de piezas y guiones paginados, con estados de carga/error y acciones concurrentes cubiertas por tests.
- Biblioteca: el formato de contenido sugiere todos los formatos usados en guiones (incluida Animación) y permite texto libre; el selector de guion ofrece todos los guiones.

### Cambiado

- El calendario muestra solo piezas publicadas según `publishedAt`; se quitaron las tarjetas, el arrastre y el drawer de guiones. Se conservan el botón y el diálogo **Publicar** (`CalendarPublishAction`) y el provider que los alimenta.
- `package.json` pasa a `0.1.2`; README, STATUS, OPERATIONS, OWNER-HANDOFF y el runbook MCP referencian el bootstrap de 44 migraciones y el orden `auth-keys`.
- `RELEASE-0.1.2.md` documenta alcance, verificación local y límites; el tag `v0.1.2-vps` queda pendiente de publicar.

### Seguridad

- Las RPCs de vínculos están revocadas para `anon`/`authenticated`; la tabla puente tiene RLS y solo `service_role` la lee o escribe.
- La migración es de una sola aplicación: aborta si la tabla ya existe y documenta la ventana sin escrituras, el chequeo de mismatch y el rollback.

### Conocido / limitado

- La migración nueva no se ejecutó contra una base real en esta unidad; la verificación es local (tests, typecheck, build y bootstrap LF).
- El calendario ya no permite planificar guiones: la planificación vive solo en el editor de guiones.
- El MCP sigue **sin prueba E2E** en un VPS, igual que en 0.1.1.

## 0.1.1 — 2026-12-09

Release correctiva de la línea VPS: deja el MCP remoto **operativo tras una instalación guiada**, sin abrir Admin ni Dynamic Client Registration. Sigue siendo fresh-only y experimental; el flujo OAuth completo no se probó E2E en un VPS real.

### Agregado

- Migración `20261209160000_mcp_oauth_hook.sql`: tabla `public.mcp_settings`, hook `public.custom_access_token_hook(jsonb)` y grants solo para `supabase_auth_admin`.
- Comandos `setup.py mcp`, `setup.py mcp-client` y `setup.py auth-keys`, con validación de `MCP_SERVER_URL`, registro privado de clientes, archivo `mcp-client.json` 0600 y recreación acotada de servicios.
- Variables OAuth Server y hook en `deploy/self-hosted/supabase.override.yaml`.
- Discovery `/.well-known/oauth-authorization-server*` explícito en Caddy; Admin y DCR siguen bloqueados.
- Runbook `deploy/self-hosted/MCP.md` con orden de instalación, configuración de cliente, verificación, backup y troubleshooting.
- `RELEASE-0.1.1.md` y tag previsto `v0.1.1-vps`.
- Tests unitarios para URL de MCP, upsert, cliente público/confidencial, archivo 0600, no impresión de secretos, `auth-keys` y drift de las cinco variables OAuth/hook.

### Cambiado

- `package.json` pasa a `0.1.1`; README, STATUS, OPERATIONS, OWNER-HANDOFF y el bootstrap mencionan 43 migraciones.
- El bootstrap fresco incluye la migración del hook y valida 43 archivos.
- La documentación de backup incluye `mcp_settings`, clientes OAuth, `JWT_KEYS`/`JWT_JWKS` y `mcp-client.json`.

### Seguridad

- Caddy mantiene 404 para `/auth/v1/admin`, `/auth/v1/admin/*` y `/auth/v1/oauth/clients/register`.
- El registro de clientes usa el Admin interno desde `supavisor`, con headers por stdin y sin imprimir el secret.
- El hook conserva todos los claims y solo cambia `aud` cuando hay `client_id` y configuración; los tokens de sesión normal no se modifican.

### Conocido / limitado

- **MCP no probado E2E:** OAuth real, consentimiento, JWKS emitido, refresh, `list_connections` y rechazo de audiencia requieren Docker/VPS y un cliente real.
- **Sin Dynamic Client Registration ni UI de administración de clientes** en esta release.
- **SMTP, backup/restore y upgrade** siguen sin cambios: no funcional/probado/ruta validada.

## 0.1.0 — 2026-12-09

Primera release empaquetada para instalar ContentOS con Supabase self-hosted en un VPS Linux. Es una instalación **fresh-only** y experimental: no se ejecutó el stack completo en un VPS real ni se probaron login, Storage, OAuth, MCP, backups o restore de extremo a extremo.

### Agregado

- Paquete `deploy/self-hosted` para instalar Supabase self-hosted y ContentOS en el mismo VPS, sin Supabase Cloud.
- `setup.py` con comandos `init`, `check-mounts`, `check-ports`, `owner` y `app`.
- Overrides de Compose que evitan publicar Postgres, pooler, Studio, gateway interno y puerto 3000; solo Caddy publica 80/443.
- Bootstrap SQL fresco con validación de lista/hashes y guarda `FRESH ONLY`.
- Caddy para el dominio de la app y el dominio de la API, con bloqueo de rutas administrativas y de registro dinámico.
- Tick interno de scheduler y `CRON_SECRET` compartido entre app y tick.
- Guía de instalación paso a paso en el README de release.
- Documentación de entrega, operaciones, proveedores y estado del stack.
- Sección SMTP con edición de `$SB/.env`, recreación de `auth` y prueba de recuperación.
- Runbook de backup/restore con DB completa, Storage, ambos `.env`, `owner.uuid`, volumen `db-config` y volúmenes de Caddy.

### Cambiado

- Se actualizó Next.js a 16.5.1, React a 19.3.1 y se activaron optimizaciones de imports; se retiró la red social fuera de alcance del código, UI, tests y migraciones.
- `preferred-connection` dejó de depender de un handle de Instagram hardcodeado: ahora usa la primera conexión disponible si no hay una selección explícita.
- Los fixtures de dashboard usan nombres de cuenta genéricos.
- El antiguo README técnico pasó a `PROJECT.md`; el nuevo `README.md` es la guía de la release VPS.
- La sección Vercel de `PROJECT.md` ya no enlaza a un archivo inexistente en esta rama: indica la rama `contentos-vercel` y su propia guía.
- `INSTAGRAM_GRAPH_API_VERSION` de la guía de proveedores se alineó con el valor por defecto del código (`v25.0`).
- `docs/PROVIDER-SETUP.md` se normalizó a UTF-8 sin BOM.

### Seguridad

- Se quitaron handles y datos personales de la documentación y de los fixtures de pruebas.
- Los documentos de release usan dominios, correos y rutas de ejemplo.
- El bootstrap y los scripts no imprimen secretos; el owner se crea por la red privada y la contraseña no se guarda.
- SMTP se entrega no funcional a propósito hasta configurar un proveedor real.

### Conocido / limitado

- **MCP no operativo:** faltan OAuth Server, hook de audiencia, JWKS/claves asimétricas, registro privado de clientes y pruebas del flujo.
- **SMTP requiere proveedor:** sin configurarlo no hay invitaciones ni recuperación de contraseña; la app no tiene pantalla de recuperación en esta versión.
- **Backup/restore no probados:** la base sola no recupera Storage.
- **Sin ruta de actualización:** 0.1.0 es fresh-only; no hay upgrade de Supabase ni de una instalación existente.
- **Sin alta disponibilidad ni backup gestionado.**