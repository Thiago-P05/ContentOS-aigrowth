# Self-hosted VPS: estado de la release 0.1.2

**Fecha de release:** 2026-12-09
**Rama:** `fix/script-publications-vps` (base `vps-0.1.0`)
**Commit base del paquete:** `2ca913f`
**Commit de release:** el commit al que apunta el tag `v0.1.2-vps`; ese tag se crea al publicar la release. Hasta entonces, verificá el commit registrado en `RELEASE-0.1.2.md` y que coincida con `HEAD` del checkout instalado.
**Estado:** experimental. La ruta está preparada y el MCP tiene sus piezas implementadas, pero **no se ejecutó el stack completo en un VPS real** ni se probaron login, Storage, OAuth, MCP, backups o restore de extremo a extremo.

La [guía self-hosted](README.md) describe el flujo fresh y sus scripts. El runbook específico de MCP está en [MCP.md](MCP.md). No usar el bootstrap sobre una base existente.

## Estado por área

| Área | Estado 0.1.2 | Qué falta para considerarla operativa |
|---|---|---|
| Instalación fresh | Preparada, no probada E2E | Ejecutar pasos 1–4 en un VPS Linux descartable y completar el smoke. |
| Scripts `setup.py` | Probados con 20 tests unitarios (1 skip POSIX) | Probar `init`, `owner`, `app`, `mcp`, `mcp-client`, `auth-keys`, `check-mounts` y `check-ports` contra Docker real. |
| Bootstrap SQL | Preparado y validado por hash; 44 migraciones; no se aplicó contra Supabase real en esta verificación | Aplicarlo contra Auth/Storage reales y verificar el segundo intento `FRESH ONLY`. |
| Vínculos de guiones | Implementado y verificado localmente; migración `20261209215901_content_item_script_links.sql` incluida en el bootstrap 44 | Aplicar la migración en una base 0.1.1 con ventana sin escrituras y ejecutar el chequeo de mismatch de la migración. |
| Login y allowlist | No probado E2E | Login del titular, rechazo de otro usuario, signup público cerrado. |
| Storage privado | No probado E2E | Carga, descarga, URL firmada y permisos del bucket. |
| SMTP | **No funcional sin proveedor** | Configurar `$SB/.env`, recrear `auth`, probar recuperación. |
| Backups y restore | **No probados** | Backup consistente de DB + Storage + secretos + `db-config` + Caddy y restore aislado. |
| Actualización | **Sin ruta validada** | 0.1.2 es fresh-only; la migración de vínculos se aplica como ventana de mantenimiento, no como upgrade general. |
| MCP | **Operativo tras pasos; no probado E2E en VPS real** | Ejecutar OAuth Server, hook, JWKS, consentimiento, refresh, audiencia y `list_connections` en un VPS descartable. |
| Publicación Instagram/TikTok | Adaptador existente, no probado en este stack | Probar con app y cuenta de prueba, sin publicar contenido real. |
| TLS / Caddy | Preparado, no probado con estos DNS | Emisión real de certificados para los dos nombres y renovación. |
| Scheduler | Tick incluido en Compose, no probado | Verificar ejecución autenticada, lock y no duplicación. |

## MCP: requisitos implementados y verificación pendiente

La release 0.1.1 agregó (0.1.2 lo conserva):

1. **OAuth Server de Auth** habilitado por el override, con consentimiento en `SITE_URL + "/oauth/consent"` y registro dinámico deshabilitado.
2. **Hook de audiencia** `public.custom_access_token_hook(jsonb)` en `supabase/migrations/20261209160000_mcp_oauth_hook.sql`; conserva los claims y cambia solo `aud` cuando hay `client_id` y fila en `public.mcp_settings`.
3. **JWKS / claves asimétricas** generadas por `setup.py auth-keys` con el script oficial del pin; Auth, REST, Realtime, Storage y Functions se recrean para verificarlas.
4. **Clientes OAuth privados** con `setup.py mcp-client`; el cliente se registra por la red interna desde `supavisor` y el archivo `$BASE/mcp-client.json` queda en 0600. Caddy mantiene bloqueados Admin y DCR.
5. **Configuración de audiencia** con `setup.py mcp`, que valida `MCP_SERVER_URL == SITE_URL + "/mcp"` y escribe una única fila en `mcp_settings`.

Verificado localmente: tests unitarios de `setup.py`, harness SQL efímero (PGlite), bootstrap de 44 migraciones en copia LF y validación de sintaxis Python. **No verificado:** OAuth real, consentimiento, JWKS emitido por Auth, refresh, llamada `list_connections` y rechazo de audiencia con un token real. Eso requiere Docker/VPS y un cliente MCP.

El contrato de herramientas y seguridad sigue en [MCP.md](../../MCP.md). El runbook operativo está en [MCP.md](MCP.md).

## SMTP: qué falta

`setup.py init` deja `SMTP_HOST=localhost`, `SMTP_USER` y `SMTP_PASS` aleatorios. No hay proveedor real. Por eso:

- no se pueden enviar invitaciones ni recuperar contraseñas;
- la app no expone una pantalla de recuperación en esta versión;
- la prueba se hace contra `POST /auth/v1/recover` después de configurar `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` y `SMTP_SENDER_NAME` en `$SB/.env` y recrear `auth`.

Usá el puerto STARTTLS del proveedor (normalmente 587). La versión de Auth de este stack no configura TLS implícito para 465. Muchos VPS bloquean el puerto 25 saliente.

## Backups: qué falta

La base sola no recupera Storage. Un backup aceptable debe incluir, en el mismo corte:

- dump PostgreSQL completo (Auth, Storage metadata y `public.mcp_settings` incluidos) y roles;
- `$SB/volumes/storage`;
- `$SB/.env` (incluye `JWT_KEYS`/`JWT_JWKS`), `$BASE/app.env`, `$BASE/owner.uuid` y `$BASE/mcp-client.json`;
- volumen Docker `supabase_db-config`;
- volúmenes de Caddy;
- revisión y pin exactos.

El restore debe probarse en un host aislado, sin DNS público ni scheduler, verificando login, descifrado, JWKS, MCP y descarga de objetos. **Nada de esto se probó en esta release.** El runbook está en [docs/OPERATIONS.md](../../docs/OPERATIONS.md); no lo trates como procedimiento validado hasta ejecutarlo.

## Condiciones para llamar a 0.1.2 "lista para producción"

- Smoke completo aprobado en un VPS Linux descartable, con evidencia sin secretos.
- Login del titular y rechazo de accesos no autorizados.
- Storage privado con carga/descarga y URL firmada.
- SMTP probado con recuperación real.
- Backup y restore aislado probados, con DB y Storage del mismo corte.
- TLS emitido y renovado para ambos dominios.
- Puertos publicados verificados en el daemon y en el firewall externo.
- Flujo MCP completo probado: JWKS, discovery, consentimiento, PKCE, audiencia, refresh, `list_connections` y rechazo de audiencia incorrecta.
- Limitaciones de MCP comunicadas por escrito al dueño.

Mientras falte cualquiera de estos puntos, la release sigue siendo **experimental** y no debe usarse como único destino de datos críticos.
