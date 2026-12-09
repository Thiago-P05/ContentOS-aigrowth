�# Release 0.1.0 � ContentOS VPS

**Fecha:** 2026-12-09
**Producto:** ContentOS
**Rama:** `release/contentos-vps`
**Commit base del paquete:** `b762680001d0d31ceb00c281c60bca871c62e030`
**Commit de release:** a completar al publicar el tag; debe coincidir con `HEAD` del checkout instalado.
**Tag:** `v0.1.0-vps` (se crea sobre el commit de release; si no existe, no instalar).
**Estado:** experimental / fresh-only.

## 1. Alcance

Esta release empaqueta ContentOS para una instalación **nueva** en un VPS Linux con **Supabase self-hosted en el mismo host**. No usa Supabase Cloud, no migra datos de otra instalación y no actualiza una base existente.

Incluye:

- stack Supabase self-hosted fijado al commit oficial `a2e41ea71b65622ee64fc7a6e08030beea6e435d`, con Postgres 17.11 por digest;
- app ContentOS en Docker, con Caddy como único publicador (80/443);
- scripts de configuración privada, validación de montajes y puertos, creación del titular y generación de `app.env`;
- bootstrap SQL fresco, transaccional, con guarda `FRESH ONLY`;
- tick interno del scheduler;
- documentación de instalación, entrega, operaciones y proveedores.

No incluye:

- MCP operativo;
- SMTP funcional sin proveedor;
- backup/restore validado;
- alta disponibilidad, réplicas o soporte gestionado;
- migración/upgrade de datos o de Supabase;
- cuentas de Supabase Cloud, dominios, DNS ni apps OAuth.

## 2. Requisitos

- Linux con Docker Engine y Compose **>= 2.24.4**.
- Python 3 estándar, git, tar, curl.
- Dos DNS públicos distintos (app y API) apuntando al VPS, resolubles desde Internet y desde contenedores.
- TCP 80/443 abiertos; UDP 443 opcional.
- Acceso administrativo a Docker (equivale a root), SSH por clave y un gestor de contraseñas.
- Salida HTTPS a registros de imágenes y proveedores; SMTP saliente si se configura correo.

## 3. Instalación

Seguir **[README.md](README.md)** y **[deploy/self-hosted/README.md](deploy/self-hosted/README.md)**. El orden es:

1. Clonar con LF y verificar tag/commit/versión `0.1.0`.
2. Validar `deploy/bootstrap-fresh.py`.
3. Preparar el directorio privado y el pin de Supabase; ejecutar `setup.py init`, `check-mounts` y `check-ports`.
4. Levantar Supabase y aplicar el bootstrap SQL fresco.
5. Ejecutar `setup.py owner` y `setup.py app`; levantar app y Caddy.
6. Configurar DNS/TLS, SMTP y proveedores.
7. Ejecutar el smoke completo.
8. Configurar backups y probar restore antes de usar datos reales.

## 4. Verificación local de esta release

Estos controles se ejecutaron en el checkout de empaquetado, **no en un VPS**. No sustituyen el smoke real.

| Control | Comando | Resultado |
|---|---|---|
| Tests de scripts self-hosted | `python -m unittest discover -s deploy/self-hosted -p test_setup.py -v` | **OK**: 7 tests, 1 skip POSIX (`test_static_mounts_reject_private_mode`), 0.021 s. |
| Instalación de dependencias | `pnpm install --frozen-lockfile` | **OK**: lockfile al día, 857 paquetes, 30.4 s. Sin fallo de red. |
| Lint, typecheck y tests | `pnpm turbo:check` | **OK**: 3 tareas, 153 archivos de test / 2125 tests passed; 4 warnings de lint, 0 errores. |
| Build de producción | `pnpm turbo:build` con las envs dummy de CI | **OK**: Next.js 16.5.1 compiló y generó 25 páginas. Durante la generación aparecieron mensajes no fatales `[workspaces] page load failed: SecurityError`; el build terminó en 0. |
| Bootstrap en checkout LF temporal | `python deploy/bootstrap-fresh.py` | **OK**: SQL válido con 42 migraciones de SQL, guarda `FRESH ONLY` y `legacy service grants` presentes; clon temporal eliminado. |
| Sintaxis de scripts shell | `sh -n deploy/smoke-bootstrap.sh` (Git Bash 5.2.37) | **OK**: exit 0. `shellcheck` no está instalado en este entorno; no se ejecutó. |

La verificación no incluye Docker, VPS, Supabase remoto, login real, OAuth, SMTP, restore ni publicación: no se ejecutaron contenedores ni se contactó un servidor. Cualquier resultado fallido se documenta; no se marca como aprobado.

## 5. Limitaciones

- **Instagram:** 0.1.0 solo soporta una app **existente** de Meta con Instagram Login. Las apps nuevas usan Unified Login y no son compatibles; sin app existente, Instagram no se conecta, lee ni publica.
- **MCP no operativo.** Faltan OAuth Server en Auth, hook de audiencia, JWKS/claves asimétricas, registro privado de clientes y pruebas de discovery, PKCE, consentimiento, refresh y audiencia. Caddy bloquea Admin y registro dinámico.
- **SMTP no funcional por defecto.** `setup.py init` deja `SMTP_HOST=localhost`; hay que configurar un proveedor y recrear `auth`. La app no tiene pantalla de recuperación; se prueba por API. El stack no configura TLS implícito para 465.
- **Backup/restore no probados.** La base sola no recupera Storage. El runbook está en `docs/OPERATIONS.md`; no es un procedimiento validado hasta ejecutarlo en un host aislado.
- **Sin upgrade.** 0.1.0 es fresh-only; no hay ruta para una instalación existente ni para cambiar el pin de Supabase.
- **Sin HA.** Una sola instancia, sin réplicas ni caché compartida.
- **Publicación limitada.** Reels de Instagram y envío a Inbox de TikTok; no hay scheduler de publicaciones ni Direct Post.
- **Sin datos reales en el smoke.** No se debe probar publicación real sin autorización y cuenta de prueba.

## 6. Próximos pasos

1. Ejecutar el smoke completo en un VPS Linux descartable y registrar evidencia sin secretos.
2. Probar backup y restore aislado, incluyendo DB, Storage, `.env`, `owner.uuid`, `db-config` y Caddy.
3. Configurar SMTP real y probar recuperación de contraseña.
4. Definir e implementar MCP (OAuth Server, hook, JWKS, clientes) antes de prometerlo.
5. Validar una ruta de actualización y el pin de Supabase en una release posterior.

## 7. Artefactos de la release

- `README.md`: guía de instalación VPS.
- `PROJECT.md`: documentación técnica histórica.
- `CHANGELOG.md`: cambios de 0.1.0.
- `deploy/self-hosted/`: stack, scripts y guía detallada.
- `deploy/self-hosted/STATUS.md`: estado y condiciones de aceptación.
- `docs/OWNER-HANDOFF.md`: entrega y firma.
- `docs/OPERATIONS.md`: backup, restore, rotación, SMTP, actualización e incidentes.
- `docs/PROVIDER-SETUP.md`: Instagram, TikTok, YouTube y Search Console.