# ContentOS 0.1.0

Guía de la release **0.1.0** (2026-12-09) para instalar ContentOS con la app en
**Vercel** y la base en **Supabase Cloud**. Es una instalación nueva y vacía: no
migra datos de una instalación anterior ni usa Supabase self-hosted.

- Rama de release: `contentos-vercel`
- Versión de `package.json`: `0.1.0`
- Alcance y limitaciones: [RELEASE-0.1.0.md](RELEASE-0.1.0.md)
- Cambios: [CHANGELOG.md](CHANGELOG.md)
- Documentación técnica completa: [PROJECT.md](PROJECT.md)

## Dos caminos de despliegue

| Camino | Cuándo usarlo | Qué necesitás |
| --- | --- | --- |
| **Vercel + Supabase Cloud** (soportado en 0.1.0) | Instalación administrada, sin servidor propio. Es el camino de esta guía. | Cuenta Vercel, proyecto Supabase Cloud nuevo, dominio opcional, Cloudflare opcional para el scheduler. |
| **VPS con Docker Compose** (self-hosted) | Querés controlar el servidor y el proxy. | Docker Engine + Compose, Python 3, psql, Supabase preparado y dominio propio. Ver [PROJECT.md → Desplegar en un VPS](PROJECT.md#desplegar-en-un-vps). |

Esta release **no entrega** una instalación VPS validada ni un MCP desplegado
como servicio. El foco es la ruta Vercel + Supabase Cloud.

## Qué incluye

ContentOS es un workspace privado para operar contenido: conecta cuentas
sociales por OAuth, sincroniza contenido y métricas a Supabase, genera
transcripciones y análisis con IA, muestra dashboard, biblioteca y audiencia, y
permite crear y editar guiones. Incluye un piloto de publicación de Reels en
Instagram y de envío a Inbox en TikTok. No incluye chatbot interno.

La transcripción automática se activa por cuenta. En YouTube solo alcanza videos
públicos de hasta 5 minutos, y cada video se intenta como máximo 5 veces; los
demás se transcriben desde el botón manual.

La app está pensada para **un titular autorizado por instalación**. El acceso se
cierra con Supabase Auth, la allowlist legacy y el aislamiento por workspace. No
es un SaaS multi-tenant abierto.

## Requisitos

- **Instagram (0.1.0):** solo se puede conectar con una **app existente de Meta que tenga Instagram Login**. Las apps nuevas de Meta usan Unified Login y no son compatibles con el adaptador de esta release; si el dueño no tiene una app existente, Instagram no se conecta, no se lee y no se publica.
- Git y acceso autorizado a la rama `contentos-vercel`.
- Node.js **24** y pnpm **11.2.2** (el repo declara `packageManager`).
- Python 3 y `psql` de PostgreSQL **15 o posterior**.
- Un proyecto **Supabase Cloud nuevo**. No sirve un Postgres genérico ni una
  instancia self-hosted para el bootstrap de esta guía.
- Una cuenta Vercel. Revisá si tu caso permite Hobby (uso personal/no comercial)
  o si necesitás Pro.
- Un dominio propio si vas a usar OAuth y Auth en producción. Para un primer
  smoke test alcanza la URL HTTPS de Vercel, pero `APP_URL` debe ser estable.
- Opcional: cuenta Cloudflare Workers para el scheduler cada minuto.

No necesitás Docker para el camino Vercel.

## Arquitectura resumida

```text
Navegador / agentes externos
        |
        v
Vercel (Next.js 16.5.1, Node 24, pnpm 11.2.2)
  - Auth SSR y allowlist
  - Route handlers, OAuth y MCP opcional
  - Cron autenticado /api/sync/cron
        |
        +--> Supabase Cloud (Postgres, Auth, Storage, Data API)
        |
        +--> OpenRouter / proveedores sociales (opcionales)
        |
        +--> Cloudflare Worker (scheduler opcional, cada minuto)
```

## Instalación en 12 pasos

### 1. Preparar el checkout

Usá un checkout aislado con finales de línea LF. El bootstrap verifica hashes de
migraciones históricas y un checkout CRLF puede hacerlo fallar.

```sh
git -c core.autocrlf=false clone --branch contentos-vercel <URL-PRIVADA> contentos-0.1.0
cd contentos-0.1.0
git rev-parse HEAD
corepack enable
pnpm install --frozen-lockfile
```

Anotá el commit. No modifiques migraciones, hashes ni archivos del repo para
sortear una validación.

### 2. Crear Supabase Cloud

Creá un proyecto nuevo en <https://supabase.com/dashboard>. Guardá la contraseña
de Postgres y la región en un gestor seguro. Verificá que Auth, Storage y Data
API estén habilitados y que el límite global de archivo de Storage sea de al
menos **50 MiB**.

No cargues datos reales todavía.

### 3. Aplicar el bootstrap de base

Configurá una conexión segura con `PGSERVICE` y `PGPASSFILE` (permisos `0600`
en Unix). Preferí conexión directa o **Session pooler**; no transaction pooler.
Usá TLS con `sslmode=verify-full`. No pongas la contraseña en argumentos ni en
el historial.

Desde la raíz del checkout LF:

```sh
(
  set -eu
  umask 077
  sql="$(mktemp)"
  trap 'rm -f "$sql"' EXIT HUP INT TERM
  python3 deploy/bootstrap-fresh.py > "$sql"
  psql -X -v ON_ERROR_STOP=1 -f "$sql"
)
```

El generador aplica una transacción, una guarda `FRESH ONLY` y los grants de
servicio. Si falla por una tabla existente, **no fuerces** el bootstrap. Si falla
por hash o por CRLF, obtené otro checkout LF; no edites los checksums.

### 4. Verificar esquema y buckets

```sql
select to_regclass('public.workspaces') as workspaces,
       to_regclass('public.dashboard_sync_schedule') as schedule,
       to_regclass('public.content_items') as content_items;

select id, public, file_size_limit from storage.buckets
 where id in ('publication-videos', 'script-assets', 'workspace-logos');
```

Esperá las tablas y los tres buckets privados. Revisá las policies de workspace,
Storage y los advisors de seguridad. El bootstrap no llena el historial de
migraciones de Supabase: guardá fuera del repo la revisión y el manifiesto.

### 5. Crear el titular y cerrar Auth

En **Authentication → Users**, creá el usuario del dueño con contraseña segura y
email confirmado. Copiá su UUID en minúsculas. Desactivá el registro público y
los logins anónimos que no uses. Dejá `ALLOWED_USER_EMAIL` vacío y usá
`ALLOWED_USER_ID`.

No actives `CONTENTOS_ENABLE_SIGNUP=true` en una instalación privada.

### 6. Crear el proyecto Vercel

Importá el repositorio como proyecto **nuevo**. Configurá:

- Framework: Next.js
- Root Directory: `/`
- Node.js: 24
- Install: `pnpm install --frozen-lockfile`
- Build: `pnpm build`

En **Settings → Environments → Production → Branch Tracking**, seleccioná
`contentos-vercel`. Verificá rama y commit en Deployments antes de asignar el
dominio. `vercel.json` declara Fluid Compute de forma explícita; la ruta de cron
tiene `maxDuration=300`.

### 7. Cargar variables de entorno

Cargá las obligatorias en **Production** y lanzá un deployment nuevo. Cambiar
una variable no actualiza un deployment existente.

| Variable | Obligatoria | Para qué |
| --- | --- | --- |
| `APP_URL` | Sí | Origen HTTPS canónico, sin ruta, puerto ni query. |
| `NEXT_PUBLIC_SUPABASE_URL` | Sí | URL del proyecto Supabase; se incorpora al bundle. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sí | Anon/publishable key; pública. |
| `SUPABASE_URL` | Sí | Misma URL, para el servidor. |
| `SUPABASE_SERVICE_ROLE_KEY` | Sí | Service-role/secret key; solo servidor. |
| `ALLOWED_USER_ID` | Sí | UUID del titular; requerido para publicación legacy. |
| `CONNECTION_ENCRYPTION_SECRET` | Sí | Cifra credenciales OAuth; respaldalo. |
| `ENABLE_EXPERIMENTAL_COREPACK` | Recomendada | `1` para respetar pnpm 11.2.2. |
| `CRON_SECRET` | Para el cron de `vercel.json` o un scheduler | Bearer del tick; aleatorio y largo. |

Opcionales: `INSTAGRAM_CLIENT_ID`/`SECRET`, `TIKTOK_CLIENT_KEY`/`SECRET`,
`YOUTUBE_CLIENT_ID`/`SECRET`, `OPENROUTER_*`, `APIFY_*`, `UPSTASH_*`,
`LANGFUSE_*` y `OPUSCLIP_*`. `NEXT_PUBLIC_REPOSITORY_URL` es opcional: si se
define con una URL HTTPS de GitHub (`owner/repo`), `/about` muestra los botones
de deploy hacia ese repositorio; si falta o es inválida, los oculta. La tabla
detallada y el alcance de cada una están en
[deploy/vercel/README.md](deploy/vercel/README.md#7-variables-de-entorno).

No pongas secretos en `NEXT_PUBLIC_`. No cruces las API keys de OpenRouter entre
dominios. No subas `.env.local`.

### 8. Desplegar y asignar dominio

Lanzá el deployment de producción de la rama correcta. Cuando esté sano, agregá
el dominio en **Vercel → Project → Domains** y seguí el DNS indicado. Vercel
gestiona TLS. Usá un único origen canónico y esperá la propagación.

Si usás Cloudflare delante, configurá SSL/TLS **Full (strict)** y reglas
compatibles con POST, callbacks y descargas por Range.

### 9. Configurar Supabase Auth URLs

En **Authentication → URL Configuration**:

- Site URL: el mismo `APP_URL`.
- Redirect URL exacta: `https://TU-DOMINIO/auth/callback`.
- Sin wildcard ni barra final distinta.

La confirmación de registro usa `/auth/callback?next=%2Fworkspaces`. Si la
necesitás, configurá SMTP propio.

### 10. Configurar proveedores y OAuth

Los callbacks exactos son:

- `https://TU-DOMINIO/api/oauth/instagram/callback`
- `https://TU-DOMINIO/api/oauth/tiktok/callback`
- `https://TU-DOMINIO/api/oauth/youtube/callback`

Seguí [docs/PROVIDER-SETUP.md](docs/PROVIDER-SETUP.md) para permisos, App
Review, sandbox y Search Console. El dueño decide qué cuentas se conectan; el
instalador no usa su cuenta personal como cuenta de la app.

### 11. Configurar el scheduler (opcional)

El tick es `GET /api/sync/cron` con `Authorization: Bearer <CRON_SECRET>`. No
publica ni ejecuta un sync completo.

`vercel.json` declara un cron nativo: una vez al día a las 09:00 UTC (06:00
`America/Argentina/Buenos_Aires`, dentro de la ventana de 120 minutos). Solo
corre en Production y requiere `CRON_SECRET`. En Hobby el disparo ocurre dentro
de esa hora, sin reintentos ese día; si la programación de `/account` queda fuera
de la ventana, el endpoint responde `skipped`.

Solo si necesitás otro horario o reintentos dentro de la ventana, podés usar en
su lugar un Cloudflare Worker cada minuto (quitando el cron de `vercel.json`).
Copiá [deploy/vercel/tick-worker.mjs](deploy/vercel/tick-worker.mjs) en un
Worker, configurá `APP_ORIGIN` y `CRON_SECRET` como secreto, y agregá el trigger
`* * * * *`. Los pasos y límites están en
[deploy/vercel/README.md](deploy/vercel/README.md#11-scheduler-opcional-con-cloudflare-workers).
No registres dos schedulers para el mismo destino.

### 12. Smoke test, backup y aceptación

Comprobá, como mínimo:

- `/api/sync/cron` sin bearer y con bearer incorrecto devuelve 401.
- Login, logout y rechazo de rutas privadas sin sesión.
- Un usuario distinto no accede al legacy ni al workspace ajeno.
- Alta/edición/borrado de un guion de prueba y lectura de un MP4 pequeño.
- Bucket `publication-videos` privado, sin URL pública.
- Si hay scheduler y cuenta real: una sola ejecución elegible al día siguiente.
  Si no, dejalo **pendiente**, no lo marques como pasado.
- Existe un backup y se probó un restore aislado.

La checklist completa está en
[deploy/vercel/README.md](deploy/vercel/README.md#12-smoke-test-posterior-al-deploy).
La aceptación formal, en [docs/OWNER-HANDOFF.md](docs/OWNER-HANDOFF.md).

## Variables: resumen por categoría

| Categoría | Variables | Notas |
| --- | --- | --- |
| Core | `APP_URL`, `ALLOWED_USER_ID`, `CONNECTION_ENCRYPTION_SECRET` | `ALLOWED_USER_EMAIL` es fallback legacy; no lo uses junto al UUID. |
| Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Service role solo servidor. |
| Deploy | `ENABLE_EXPERIMENTAL_COREPACK` | pnpm 11.2.2. |
| Scheduler | `CRON_SECRET` | Opcional; mismo valor en Vercel y Worker. |
| OAuth | `INSTAGRAM_*`, `TIKTOK_*`, `YOUTUBE_*` | Opcionales; callbacks exactos. |
| IA | `OPENROUTER_*` | Opcionales; claves independientes por dominio. |
| Rate limit | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Opcional; sin ambos se deshabilita. |
| Observabilidad | `LANGFUSE_*` | Opcional. |
| Otros | `APIFY_*`, `OPUSCLIP_*` | Opcionales; módulos avanzados. |

## Orden de despliegue

1. Supabase Cloud nuevo.
2. Bootstrap y verificación de esquema/buckets.
3. Titular de Auth y cierre de signup.
4. Proyecto Vercel, rama, Node 24 y pnpm.
5. Variables de Production.
6. Deployment.
7. Dominio/DNS/TLS.
8. Site URL y redirect de Supabase Auth.
9. Callbacks OAuth y Search Console.
10. Scheduler opcional.
11. Smoke test.
12. Backup inicial y aceptación.

No asignes el dominio definitivo ni conectes cuentas reales antes de que el
deployment correcto esté verificado.

## Verificación local antes de entregar

```sh
pnpm install --frozen-lockfile
pnpm turbo:check
pnpm turbo:build
node --test deploy/vercel/tick-worker.check.mjs
```

El build de CI usa variables dummy, nunca secretos. Si el build local necesita
variables adicionales, usá valores ficticios solo para compilar y documentá
cuáles fueron.

## Seguridad: reglas mínimas

- El repositorio, los issues y los logs no contienen secretos.
- `SUPABASE_SERVICE_ROLE_KEY`, `CONNECTION_ENCRYPTION_SECRET`, `CRON_SECRET` y
  los client secrets viven solo en el servidor.
- El registro público de Supabase Auth queda desactivado.
- El dueño entrega accesos por un gestor de contraseñas o una invitación de rol,
  nunca por chat o captura.
- `CONNECTION_ENCRYPTION_SECRET` se respalda; rotarlo sin migración vuelve
  ilegibles las credenciales OAuth.
- Un cambio de variable requiere redeploy. `NEXT_PUBLIC_*` se fija en build.
- El bucket `publication-videos` es privado; las URLs firmadas son temporales.

## Backups, rollback e incidentes

- Supabase Cloud: backups según el plan; probá un restore en un proyecto
  aislado. No uses un restore destructivo sobre producción sin aprobación.
- Vercel: el código vive en Git; Instant Rollback vuelve a un deployment
  anterior elegible, pero no revierte Supabase ni Storage.
- Deshabilitá el scheduler durante un rescate y reactivá uno solo después de
  verificar.
- La rotación de secretos, los logs y la matriz de incidentes están en
  [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Documentación

| Documento | Para qué |
| --- | --- |
| [deploy/vercel/README.md](deploy/vercel/README.md) | Guía de infraestructura Vercel + Supabase Cloud. |
| [docs/PROVIDER-SETUP.md](docs/PROVIDER-SETUP.md) | Instagram/Meta, TikTok, YouTube y Search Console. |
| [docs/OWNER-HANDOFF.md](docs/OWNER-HANDOFF.md) | Roles, entregables, aceptación y límites. |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Backups, rollback, secretos, logs e incidentes. |
| [PROJECT.md](PROJECT.md) | Arquitectura, rutas, modelo de datos y VPS. |
| [CHANGELOG.md](CHANGELOG.md) | Cambios de la release. |
| [RELEASE-0.1.0.md](RELEASE-0.1.0.md) | Alcance, verificación y limitaciones de 0.1.0. |

## Limitaciones de 0.1.0

- TikTok Inbox **no es Direct Post**: el usuario termina de publicar en TikTok.
- YouTube es solo lectura.
- El MCP remoto es opcional y no se entrega como servicio validado en VPS.
- No hay SLA ni soporte 24/7.
- No se migran datos existentes.
- La cobertura E2E es parcial; el smoke test es obligatorio.
- Vercel Hobby y Supabase Free tienen límites y pueden pausar o agotar cuota.
- Los proveedores pueden cambiar permisos o requisitos de revisión.
