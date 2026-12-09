# Self-hosted VPS: estado de la release 0.1.0

**Fecha de release:** 2026-12-09
**Rama:** `release/contentos-vps`
**Commit base del paquete:** `b762680`
**Commit de release:** se completa al publicar el tag `v0.1.0-vps` (ver [RELEASE-0.1.0.md](../../RELEASE-0.1.0.md)).
**Estado:** experimental. La ruta está preparada, pero **no se ejecutó el stack completo en un VPS real** ni se probaron login, Storage, OAuth, MCP, backups o restore de extremo a extremo.

La [guía self-hosted](README.md) describe el flujo fresh, sus scripts y el smoke en un VPS descartable. No usar el bootstrap sobre una base existente.

## Estado por área

| Área | Estado 0.1.0 | Qué falta para considerarla operativa |
|---|---|---|
| Instalación fresh | Preparada, no probada E2E | Ejecutar pasos 14 en un VPS Linux descartable y completar el smoke. |
| Scripts `setup.py` | Probados con tests unitarios | Probar `init`, `owner`, `app`, `check-mounts` y `check-ports` contra Docker real. |
| Bootstrap SQL | Preparado y validado por hash; no se aplicó contra Supabase real en esta verificación | Aplicarlo contra Auth/Storage reales y verificar el segundo intento `FRESH ONLY`. |
| Login y allowlist | No probado E2E | Login del titular, rechazo de otro usuario, signup público cerrado. |
| Storage privado | No probado E2E | Carga, descarga, URL firmada y permisos del bucket. |
| SMTP | **No funcional sin proveedor** | Configurar `$SB/.env`, recrear `auth`, probar recuperación. |
| Backups y restore | **No probados** | Backup consistente de DB + Storage + secretos + `db-config` + Caddy y restore aislado. |
| Actualización | **Sin ruta validada** | 0.1.0 es fresh-only; no hay upgrade de Supabase ni de una instalación existente. |
| MCP | **No operativo** | OAuth Server, hook de audiencia, JWKS/OIDC, clientes estáticos y pruebas completas. |
| Publicación Instagram/TikTok | Adaptador existente, no probado en este stack | Probar con app y cuenta de prueba, sin publicar contenido real. |
| TLS / Caddy | Preparado, no probado con estos DNS | Emisión real de certificados para los dos nombres y renovación. |
| Scheduler | Tick incluido en Compose, no probado | Verificar ejecución autenticada, lock y no duplicación. |

## MCP: por qué no está listo

`MCP.md` sigue siendo el contrato, pero el servidor remoto **no se promete operativo** en esta release. En el stack oficial fijado:

1. **OAuth Server de Auth:** las rutas existen en el gateway, pero la configuración `GOTRUE_OAUTH_SERVER_*` sigue comentada en el Compose oficial. No alcanza con poner variables en el `.env`: hay que conectar el servicio y probar discovery, PKCE, consentimiento, issuer, refresh y audiencia.
2. **Custom Access Token Hook:** no está implementado el hook que conserva los claims y cambia únicamente `aud` a la URL exacta de `MCP_SERVER_URL` cuando existe `client_id`. Tampoco sus grants ni su configuración.
3. **JWKS / claves asimétricas:** no se configuraron las claves oficiales ni los verificadores. No basta con generar variables si no se conectan a los servicios. Los JWT legacy que usa la app deben seguir funcionando.
4. **Clientes OAuth:** no hay registro privado de clientes con redirect URI exacta ni una herramienta segura para hacerlo. Caddy bloquea `/auth/v1/oauth/clients/register` y `/auth/v1/admin/*` desde Internet.
5. **Pruebas:** no se probaron discovery, PKCE, consentimiento, firma JWKS, audiencia exacta, refresh, rechazo de audiencia incorrecta ni el flujo completo con un cliente MCP.

No habilites rutas administrativas o de registro dinámico como atajo. Si un cliente necesita MCP, tratá esta release como **no compatible** hasta completar esos puntos.

## SMTP: qué falta

`setup.py init` deja `SMTP_HOST=localhost`, `SMTP_USER` y `SMTP_PASS` aleatorios. No hay proveedor real. Por eso:

- no se pueden enviar invitaciones ni recuperar contraseñas;
- la app no expone una pantalla de recuperación en esta versión;
- la prueba se hace contra `POST /auth/v1/recover` después de configurar `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` y `SMTP_SENDER_NAME` en `$SB/.env` y recrear `auth`.

Usá el puerto STARTTLS del proveedor (normalmente 587). La versión de Auth de este stack no configura TLS implícito para 465. Muchos VPS bloquean el puerto 25 saliente.

## Backups: qué falta

La base sola no recupera Storage. Un backup aceptable debe incluir, en el mismo corte:

- dump PostgreSQL completo (Auth y Storage metadata incluidos) y roles;
- `$SB/volumes/storage`;
- `$SB/.env`, `$BASE/app.env`, `$BASE/owner.uuid`;
- volumen Docker `supabase_db-config`;
- volúmenes de Caddy;
- revisión y pin exactos.

El restore debe probarse en un host aislado, sin DNS público ni scheduler, verificando login, descifrado y descarga de objetos. **Nada de esto se probó en esta release.** El runbook está en [docs/OPERATIONS.md](../../docs/OPERATIONS.md); no lo trates como procedimiento validado hasta ejecutarlo.

## Condiciones para llamar a 0.1.0 "lista para producción"

- Smoke completo aprobado en un VPS Linux descartable, con evidencia sin secretos.
- Login del titular y rechazo de accesos no autorizados.
- Storage privado con carga/descarga y URL firmada.
- SMTP probado con recuperación real.
- Backup y restore aislado probados, con DB y Storage del mismo corte.
- TLS emitido y renovado para ambos dominios.
- Puertos publicados verificados en el daemon y en el firewall externo.
- Limitaciones de MCP comunicadas por escrito al dueño.

Mientras falte cualquiera de estos puntos, la release sigue siendo **experimental** y no debe usarse como único destino de datos críticos.