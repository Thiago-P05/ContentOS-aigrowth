# Release 0.1.1 — ContentOS VPS

**Fecha:** 2026-12-09
**Producto:** ContentOS
**Rama:** `release/contentos-vps`
**Commit base del paquete:** `b7cf1e6`
**Commit de release:** el commit al que apunta el tag `v0.1.1-vps`; verificalo con `git rev-parse v0.1.1-vps` y que coincida con `HEAD` del checkout instalado.
**Tag:** `v0.1.1-vps` (se crea sobre el commit de release; si no existe, no instalar).
**Estado:** experimental / fresh-only.

## 1. Alcance

Esta release corrige la brecha de MCP de 0.1.0 y deja el servidor remoto **operativo tras una instalación guiada**. No usa Supabase Cloud, no migra datos de otra instalación y no actualiza una base existente.

Incluye:

- OAuth Server de Supabase Auth habilitado por el override, con consentimiento en `SITE_URL + "/oauth/consent"` y Dynamic Client Registration deshabilitado.
- Migración `20261209160000_mcp_oauth_hook.sql`: `public.mcp_settings` y `public.custom_access_token_hook(jsonb)`.
- Hook que conserva los claims y cambia solo `aud` a `MCP_SERVER_URL` cuando el token tiene `client_id` y hay configuración.
- Comandos `setup.py mcp`, `setup.py mcp-client` y `setup.py auth-keys`.
- Generación de claves asimétricas/JWKS con el script oficial del pin de Supabase y recreación acotada de `auth`, `rest`, `realtime`, `storage` y `functions`.
- Registro privado de clientes OAuth desde la red interna; `$BASE/mcp-client.json` en 0600 y sin imprimir el secret.
- Caddy con discovery OAuth explícito y bloqueo de Admin/DCR.
- Runbook `deploy/self-hosted/MCP.md`.
- 20 tests unitarios de scripts (1 skip POSIX) y bootstrap de 43 migraciones.

No incluye:

- prueba E2E del flujo OAuth/consentimiento/JWKS/`list_connections` en un VPS real;
- Dynamic Client Registration ni UI de administración de clientes;
- SMTP funcional sin proveedor;
- backup/restore validado;
- actualización desde 0.1.0, upgrade de Supabase ni migración de datos;
- alta disponibilidad, réplicas o soporte gestionado.

## 2. Requisitos

- Linux con Docker Engine y Compose **>= 2.24.4**.
- Python 3 estándar, git, tar, curl y `sh` para el script de claves del pin.
- Dos DNS públicos distintos (app y API) apuntando al VPS, resolubles desde Internet y desde contenedores.
- TCP 80/443 abiertos; UDP 443 opcional.
- Acceso administrativo a Docker (equivale a root), SSH por clave y un gestor de contraseñas.
- Supabase oficial fijado a `a2e41ea71b65622ee64fc7a6e08030beea6e435d`; el override fija Postgres 17.11 por digest.

## 3. Instalación

Seguir **[deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md)** para MCP y **[README.md](README.md)** para el recorrido general. El orden es:

1. Clonar con LF y verificar tag `v0.1.1-vps`, commit y versión `0.1.1`.
2. Preparar el directorio privado, el pin de Supabase, `setup.py init`, `check-mounts` y `check-ports`.
3. Levantar Supabase.
4. `setup.py auth-keys` y verificar JWKS.
5. Aplicar el bootstrap fresco de **43 migraciones**.
6. `setup.py owner` y `setup.py app`; levantar app y Caddy.
7. `setup.py mcp` y `setup.py mcp-client`.
8. Verificar discovery, consentimiento, PKCE, audiencia, refresh y `list_connections`.
9. Configurar SMTP, backups y restore antes de usar datos reales.

No se agregó una ruta de upgrade: 0.1.1 es fresh-only.

## 4. Verificación local de esta release

Estos controles se ejecutaron en el checkout de empaquetado, **no en un VPS**. No sustituyen el smoke real. El harness SQL PGlite se ejecutó localmente durante el desarrollo y **no está incluido en el repo**; no es un artefacto reproducible por un tercero sin recrearlo.

| Control | Comando | Resultado |
|---|---|---|
| Tests de scripts self-hosted | `python -m unittest discover -s deploy/self-hosted -p test_setup.py -v` | **OK**: 20 tests, 1 skip POSIX, 0 fallos. |
| SQL de la migración | Harness PGlite/Postgres efímero local, sin Docker, **no incluido en el repo** | **OK**: 10 comprobaciones (tabla, check de URL, grants, hook con/sin `client_id` y settings, ejecución como `supabase_auth_admin`, denegación a `anon`). |
| Bootstrap en copia LF temporal | `python deploy/bootstrap-fresh.py` | **OK**: 43 migraciones, guarda `FRESH ONLY`, tabla y hook presentes, SQL sin CR. |
| Sintaxis del Caddyfile | `caddy validate --config deploy/self-hosted/Caddyfile --adapter caddyfile` (Caddy 2.11.9) | **OK**: `Valid configuration`; solo warning de formato (tabs vs. espacios). |
| Lint, typecheck y tests de la app | `pnpm turbo:check` | **OK**: 3 tareas, 154 archivos / 2126 tests passed; 4 warnings de lint, 0 errores; 32.056 s. |
| Build de producción | `pnpm turbo:build` con las envs dummy de CI | **OK**: Next.js 16.5.1 compiló y generó 25 páginas; 14.643 s. Durante la generación aparecieron mensajes no fatales `[workspaces] page load failed: SecurityError`; el build terminó en 0. |
| `git diff --check` | — | **OK**: sin errores de whitespace. |
| Datos personales | Búsqueda del término de red profesional prohibido en todo el repo | **OK**: 0 coincidencias. |

La verificación **no incluye** Docker, VPS, Supabase remoto, OAuth real, consentimiento, JWKS emitido por Auth, refresh, `list_connections`, SMTP, publicación ni restore. Cualquier resultado fallido se documenta; no se marca como aprobado.

## 5. Limitaciones

- **MCP no probado E2E.** Las piezas están implementadas y los tests cubren la lógica local, pero el flujo real requiere Docker/VPS y un cliente MCP.
- **Sin DCR.** Los clientes deben registrarse con `setup.py mcp-client`; Caddy bloquea el registro dinámico y Admin.
- **Un solo MCP por instalación.** `mcp_settings` tiene una fila y `aud` es una sola URL.
- **SMTP no funcional por defecto.** Requiere proveedor y recrear `auth`.
- **Backup/restore no probados.** La base sola no recupera Storage; el restore debe incluir `mcp-client.json` y las claves/JWKS.
- **Sin upgrade.** 0.1.1 es fresh-only; no hay ruta para una instalación existente ni para cambiar el pin de Supabase.
- **Sin HA.** Una sola instancia, sin réplicas ni caché compartida.
- **Rate limit MCP opcional.** Sin Upstash configurado, la app lo desactiva y lo advierte en logs.

## 6. Próximos pasos

1. Ejecutar el smoke completo en un VPS Linux descartable, incluido el flujo MCP de `deploy/self-hosted/MCP.md`.
2. Probar backup y restore aislado, incluyendo `mcp_settings`, clientes OAuth, `mcp-client.json`, `.env` con `JWT_KEYS`/`JWT_JWKS` y `db-config`.
3. Configurar SMTP real y probar recuperación.
4. Definir una ruta de upgrade y validar el pin de Supabase en una release posterior.

## 7. Artefactos de la release

- `README.md`: guía de instalación VPS.
- `deploy/self-hosted/MCP.md`: runbook operativo de MCP.
- `deploy/self-hosted/README.md`: guía detallada del stack.
- `deploy/self-hosted/STATUS.md`: estado y condiciones de aceptación.
- `docs/OWNER-HANDOFF.md`: entrega y firma.
- `docs/OPERATIONS.md`: backup, restore, rotación, SMTP, actualización e incidentes.
- `CHANGELOG.md`: cambios de 0.1.1.
- `RELEASE-0.1.0.md`: release histórica.
