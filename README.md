# ContentOS 0.1.2 — instalación en un VPS con Supabase self-hosted

Esta es la guía de instalación de la release **0.1.2** en un VPS Linux propio. ContentOS y Supabase corren en Docker **en el mismo servidor**: Postgres, Auth, Storage, la API y Caddy forman parte del stack. **No se crea ni se necesita una cuenta de Supabase Cloud** para esta ruta.

> **Estado real de la release:** el paquete está preparado y sus scripts tienen pruebas unitarias, pero la combinación completa **no se ejecutó todavía en un VPS real**. El smoke, el login, el Storage y el restore deben probarse en una instancia descartable antes de usarla con datos reales. Leé [deploy/self-hosted/STATUS.md](deploy/self-hosted/STATUS.md) antes de empezar. La guía detallada del stack es [deploy/self-hosted/README.md](deploy/self-hosted/README.md); este documento ordena el recorrido completo y no reemplaza esa guía.

Si buscás Vercel con Supabase Cloud, esta rama no es el destino: usá la rama `contentos-vercel` y su propia guía `deploy/vercel/README.md`.

## Índice

1. [Qué se instala y qué no](#1-qué-se-instala-y-qué-no)
2. [Requisitos](#2-requisitos)
3. [Decisiones previas](#3-decisiones-previas)
4. [Clonar y verificar la release](#4-clonar-y-verificar-la-release)
5. [Preparar Supabase self-hosted](#5-preparar-supabase-self-hosted)
6. [Primer titular y aplicación](#6-primer-titular-y-aplicación)
7. [DNS, TLS y firewall](#7-dns-tls-y-firewall)
8. [SMTP y recuperación de contraseña](#8-smtp-y-recuperación-de-contraseña)
9. [Instagram, TikTok, YouTube y Search Console](#9-instagram-tiktok-youtube-y-search-console)
10. [Smoke test de aceptación](#10-smoke-test-de-aceptación)
11. [Backups y restore](#11-backups-y-restore)
12. [Actualización](#12-actualización)
13. [Limitaciones conocidas](#13-limitaciones-conocidas)
14. [Mapa de documentación](#14-mapa-de-documentación)

## 1. Qué se instala y qué no

En esta ruta, el VPS ejecuta:

- **ContentOS**: la aplicación Next.js, su proxy Caddy y el tick interno del scheduler.
- **Supabase self-hosted**: Postgres, Auth, Storage, REST, Realtime y el gateway de API, fijados a una revisión oficial de `supabase/supabase`.
- **Caddy**: único servicio que publica puertos. Termina TLS y enruta el dominio de la app y el dominio de la API.

No se instala ni se configura:

- una organización o un proyecto de Supabase Cloud;
- Supabase Studio expuesto a Internet (queda sin publicación; es para mantenimiento privado);
- Postgres, el pooler o el puerto 3000 expuestos a Internet;
- un sistema de alta disponibilidad, réplicas o backup automático gestionado.

El MCP remoto tiene las piezas implementadas en esta release (OAuth Server, hook de audiencia, JWKS y clientes privados), pero **requiere los pasos de [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md)** y todavía no se probó E2E en un VPS real. Ver [Limitaciones](#13-limitaciones-conocidas).

## 2. Requisitos

Antes de empezar, el VPS debe cumplir:

- **Linux** con una arquitectura soportada por las imágenes oficiales. La instalación no está pensada para ejecutarse desde Windows.
- **Docker Engine** con el daemon funcionando.
- **Docker Compose >= 2.24.4**. Es obligatorio por el uso de `!reset` y `!override` en los overrides.
- **Python 3** estándar. Los scripts de `deploy/self-hosted` no necesitan paquetes de terceros.
- **git**, **tar**, **curl** y utilidades POSIX básicas.
- **Dos nombres DNS públicos distintos**: uno para la app y otro para la API de Supabase. Ejemplos de sintaxis: `app.example.com` y `api.example.com`. No uses los del ejemplo.
- **Puertos TCP 80 y 443** abiertos al público. UDP 443 es opcional para HTTP/3.
- Salida HTTPS a los registros de imágenes y a los proveedores que uses (OpenRouter, Meta, TikTok, Google).
- Espacio en disco y memoria suficientes para todas las imágenes y para los backups. No hay un mínimo validado en esta release; dimensioná según el uso y medí antes de producción.

El usuario que administra Docker puede leer los secretos de los contenedores. **El acceso al daemon Docker equivale a root.** Usá una cuenta de administración con SSH por clave, no compartas esa cuenta y limitá quién puede leer `$BASE` y los backups.

Comprobaciones rápidas:

```bash
docker compose version
python3 --version
git --version
tar --version
```

Si `docker compose version` es menor que 2.24.4, actualizá Compose antes de seguir.

## 3. Decisiones previas

Definí y anotá en un lugar privado:

- Los dos dominios: `APP_DOMAIN` y `API_DOMAIN`. Deben ser distintos, en minúsculas, sin esquema, puerto ni ruta.
- El correo del dueño que va a iniciar sesión. No lo pongas en el repositorio.
- Quién administra el DNS y quién va a mantener el VPS después de la entrega.
- El gestor de contraseñas donde se guardará la contraseña del dueño y los secretos que se generen.
- La ventana de mantenimiento y la política de backups.
- Qué cuentas sociales se van a conectar. No conectes cuentas reales hasta completar el smoke.

La app es de un solo titular. No la presentes como un SaaS multiusuario: el modelo de datos y la allowlist están pensados para una operación privada.

## 4. Clonar y verificar la release

El repositorio puede ser privado. Usá la URL y el acceso que te haya dado quien mantiene el proyecto. Cloná con **LF** explícito: `bootstrap-fresh.py` valida hashes de bytes y rechaza migraciones con CRLF.

```bash
set -eu
umask 077
REPO="$HOME/contentos-src"
git -c core.autocrlf=false clone REPO_URL "$REPO"
cd "$REPO"
git -c core.autocrlf=false fetch --tags
git -c core.autocrlf=false checkout v0.1.2-vps
```

Verificá que sea exactamente la release publicada:

```bash
test "$(git describe --tags --exact-match HEAD)" = "v0.1.2-vps"
test "$(python3 -c 'import json; print(json.load(open("package.json"))["version"])')" = "0.1.2"
git show -s --format='%H %ad %s' --date=short HEAD
```

La última línea debe coincidir con el commit al que apunta el tag `v0.1.2-vps` (`git rev-parse v0.1.2-vps`). Ese tag se crea al publicar la release; hasta que exista, usá el commit registrado en `RELEASE-0.1.2.md`. Si el tag no existe, el hash no coincide con `HEAD` o `RELEASE-0.1.2.md` todavía no está firmado, **detenete**: no instales una revisión distinta.

Validá que el generador de SQL y las migraciones coincidan antes de tocar el servidor:

```bash
python3 deploy/bootstrap-fresh.py > /dev/null
```

Ese comando no aplica nada: solo valida la lista y los hashes. No edites migraciones históricas para "hacer que funcione".

## 5. Preparar Supabase self-hosted

Seguí **[deploy/self-hosted/README.md](deploy/self-hosted/README.md)**, secciones **1 a 3**, en una shell privada y en orden. Es la fuente autoritativa para esta parte. El resumen del recorrido es:

1. Crear un directorio privado fuera del repositorio, por ejemplo `$HOME/contentos-private`, y verificar el commit oficial de Supabase fijado por la release.
2. Extraer únicamente el directorio `docker` de ese commit y guardar el marcador `supabase-commit.txt`.
3. Ejecutar `setup.py init "$SB" "$APP_DOMAIN" "$API_DOMAIN"` para generar el `.env` privado de Supabase.
4. Ejecutar `setup.py check-mounts "$SB"` y validar permisos `700` del directorio base y `600` del `.env`.
5. Validar puertos con `setup.py check-ports supabase ...`, crear la red `contentos-supabase-gateway` y levantar Supabase con `up -d --wait`.
6. Ejecutar `setup.py auth-keys "$SB"` para generar claves asimétricas/JWKS y recrear Auth, REST, Realtime, Storage y Functions.
7. Generar el SQL (44 migraciones) con `deploy/bootstrap-fresh.py` y aplicarlo con `psql` **solo después** de que Auth y Storage estén saludables. La revisión 0.1.2 incluye `20261209215901_content_item_script_links.sql` además de la migración de MCP de 0.1.1.

No uses `supabase link`, `supabase db push` ni el editor SQL de Supabase Cloud: esa base no existe en esta ruta. El bootstrap se aplica por `psql` dentro del contenedor, en una transacción, y **solo sobre una base vacía**. La guarda `FRESH ONLY` debe rechazar una segunda aplicación.

> **No continúes** si el directorio privado ya existía, si `check-mounts` o `check-ports` fallan, si el arranque no queda saludable o si el SQL falla. No borres volúmenes ni repitas a ciegas.

## 6. Primer titular y aplicación

Con Supabase saludable, creá el único titular y generá la configuración privada de la app. Elegí el correo y la contraseña en los prompts; no los pases por argumentos ni los dejes en el historial.

```bash
set -eu
REPO="$HOME/contentos-src"
BASE="$HOME/contentos-private"
SB="$BASE/docker"
cd "$REPO"

python3 deploy/self-hosted/setup.py owner "$SB"
python3 deploy/self-hosted/setup.py app "$SB"
```

`owner` crea el usuario en Auth por la red privada y guarda solo `$BASE/owner.uuid`. La contraseña no se guarda: ponela en el gestor de contraseñas. Si el resultado es ambiguo, **no reintentes a ciegas**: inspeccioná Auth de forma privada antes de volver a ejecutar.

`app` genera `$BASE/app.env` con `ALLOWED_USER_ID`, las claves de Supabase, `APP_URL`, `MCP_SERVER_URL`, `CONNECTION_ENCRYPTION_SECRET` y `CRON_SECRET`. Ese archivo es privado y debe ir en los backups.

Definí las dos listas de Compose que vas a usar en el resto de la guía:

```bash
export CONTENTOS_ENV_FILE="$BASE/app.env"
S=(docker compose --project-directory "$SB" --env-file "$SB/.env" -f "$SB/docker-compose.yml" -f "$REPO/deploy/self-hosted/supabase.override.yaml")
A=(docker compose --project-directory "$REPO" --env-file "$CONTENTOS_ENV_FILE" -f "$REPO/compose.yaml" -f "$REPO/deploy/self-hosted/app.override.yaml")
```

Validá los puertos de la app y levantala:

```bash
set -eu
umask 077
config=$(mktemp "$BASE/config.XXXXXX")
trap 'rm -f "$config"' EXIT
"${A[@]}" config --format json > "$config"
python3 "$REPO/deploy/self-hosted/setup.py" check-ports app "$config" "$CONTENTOS_ENV_FILE"
rm -f "$config"
"${A[@]}" up -d --build --wait --wait-timeout 600
```

Los únicos puertos publicados deben ser TCP 80, TCP 443 y UDP 443 de Caddy. La app no publica el 3000. El healthcheck de Compose comprueba que `/login` responda sin 5xx; **no** prueba Supabase, Storage, OAuth ni el scheduler.

Si más adelante agregás variables `NEXT_PUBLIC_*`, hay que reconstruir la imagen. Los secretos de OAuth, SMTP y cron se leen en runtime.

## 7. DNS, TLS y firewall

1. Creá registros DNS para `APP_DOMAIN` y `API_DOMAIN` apuntando al VPS. Ambos nombres deben resolver desde Internet **y desde los contenedores** (hairpin/NAT). Si el DNS interno del VPS no resuelve los nombres públicos, Auth y Storage pueden fallar aunque el navegador funcione.
2. Abrí solo TCP 80 y 443 al público; UDP 443 es opcional. Restringí SSH a tus direcciones.
3. No publiques Postgres, el pooler, Studio, el gateway interno ni el puerto 3000. Docker puede saltear reglas de `ufw`; verificá también el firewall del proveedor y las publicaciones reales del daemon.
4. Caddy obtiene y renueva TLS automáticamente. Conservá sus volúmenes; si los borrás, puede volver a emitir certificados y chocar con límites de Let's Encrypt.

Comprobaciones desde fuera:

```bash
curl -fsS -I "https://$APP_DOMAIN/login"
curl -fsS "https://$API_DOMAIN/auth/v1/health"
```

No uses aliases ni IP en lugar del dominio canónico. `APP_URL`, `SITE_URL` y `MCP_SERVER_URL` deben usar el origen HTTPS exacto, sin puerto, ruta ni `www` si no es el canónico.

## 8. SMTP y recuperación de contraseña

La instalación deja SMTP **no funcional** a propósito: `setup.py init` escribe `SMTP_HOST=localhost` y credenciales aleatorias. Sin un proveedor real no se pueden enviar invitaciones ni recuperar contraseñas. Configuralo antes de entregar la instalación.

1. Entrá a `$SB/.env` con un editor seguro. El archivo debe seguir en `0600`.
2. Reemplazá estas variables por las de tu proveedor:

   ```dotenv
   SMTP_HOST=smtp.example.com
   SMTP_PORT=587
   SMTP_USER=usuario-del-proveedor
   SMTP_PASS=clave-o-app-password
   SMTP_ADMIN_EMAIL=no-reply@example.com
   SMTP_SENDER_NAME=ContentOS
   ```

   Usá los valores reales de tu proveedor. No copies estas líneas al repositorio ni a un ticket. `SMTP_ADMIN_EMAIL` debe ser una dirección que el proveedor te autorice a usar como remitente.

3. Recreá **solo** el servicio `auth` para que lea el nuevo entorno. Un `restart` no vuelve a leer el archivo:

   ```bash
   "${S[@]}" up -d --force-recreate auth
   "${S[@]}" logs --tail=50 auth
   ```

4. Probá recuperación de contraseña. Esta versión **no incluye pantalla de recuperación** en la app; la prueba se hace contra el endpoint de Auth. No imprimas la anon key ni la pases por el historial. Un ejemplo seguro usando un archivo temporal privado:

   ```bash
   set -eu
   umask 077
   cfg=$(mktemp "$BASE/recover.XXXXXX")
   trap 'rm -f "$cfg"' EXIT
   ANON_KEY=$(grep '^ANON_KEY=' "$SB/.env" | cut -d= -f2-)
   {
     printf '%s\n' 'silent' 'show-error' 'output = /dev/null' 'write-out = "%{http_code}\n"'
     printf 'url = "https://%s/auth/v1/recover"\n' "$API_DOMAIN"
     printf 'header = "apikey: %s"\n' "$ANON_KEY"
     printf '%s\n' 'header = "Content-Type: application/json"'
     printf '%s\n' 'data = "{\"email\":\"OWNER_EMAIL\"}"'
   } > "$cfg"
   curl --config "$cfg"
   ```

   El endpoint devuelve `200` exista o no el usuario, para no revelar cuentas. Revisá la bandeja del dueño y spam. Hay un límite de frecuencia (por defecto 60 segundos para recuperación). Reemplazá `OWNER_EMAIL` por el correo real solo en tu ejecución privada.

Notas importantes:

- **Usá el puerto STARTTLS del proveedor, normalmente 587.** La versión de Auth de este stack no configura TLS implícito para 465; no asumas que 465 funciona.
- Muchos VPS bloquean el puerto 25 saliente. No lo uses para probar; usá el puerto autenticado del proveedor.
- Si el correo no llega, revisá DNS, credenciales, firewall de salida, límites del proveedor y logs de `auth` sin volcar secretos. No actives logging de SMTP con cuerpos de correo en producción.
- Cambiar `SMTP_PASS` exige recrear `auth` y rotar la credencial en el proveedor si se expuso.

## 9. Instagram, TikTok, YouTube y Search Console

La guía completa, con permisos, callbacks y errores típicos, está en **[docs/PROVIDER-SETUP.md](docs/PROVIDER-SETUP.md)**. Leela antes de crear apps en los portales.

Resumen operativo para esta instalación:

- Las variables de proveedores van en `$BASE/app.env`, **no** en `$SB/.env` (ese es el entorno de Supabase). Mantené `app.env` en `0600`.
- Los callbacks deben ser exactamente:
  - `https://APP_DOMAIN/api/oauth/instagram/callback`
  - `https://APP_DOMAIN/api/oauth/tiktok/callback`
  - `https://APP_DOMAIN/api/oauth/youtube/callback`
- Después de editar `app.env`, recreá app y tick:

  ```bash
  "${A[@]}" up -d --force-recreate app tick
  ```

- Instagram usa **Instagram Login**, no una app exclusiva de Unified Login, para el piloto de publicación. TikTok usa Login Kit y Content Posting API para enviar a Inbox; no es publicación directa. YouTube es solo lectura. Search Console se verifica por DNS o archivo y no carga variables en ContentOS.
- No pidas permisos que la app no usa. No desactives la validación de firma de TikTok ni la verificación de origen.
- No pruebes una publicación real sin autorización explícita del dueño. Un Reel confirmado se publica de verdad.

## 10. Smoke test de aceptación

Hacé el smoke **completo** de [deploy/self-hosted/README.md](deploy/self-hosted/README.md), sección 5, en un VPS Linux descartable y con datos de prueba. Como mínimo, verificá desde fuera:

- [ ] `https://APP_DOMAIN` y `https://API_DOMAIN` responden con TLS válido.
- [ ] El login del dueño funciona y el dashboard abre.
- [ ] El signup público está rechazado y `/auth/v1/admin/*` devuelve 404 desde Internet.
- [ ] El bucket privado permite subir y descargar un objeto de prueba; una URL firmada funciona sin hacer público el bucket.
- [ ] `docker compose ps` muestra los servicios esperados; solo Caddy publica puertos.
- [ ] Reiniciar la app no pierde datos; el tick corre cada minuto sin duplicar el día.
- [ ] El intento de aplicar el bootstrap por segunda vez falla específicamente por `FRESH ONLY`, sin modificar datos.
- [ ] SMTP envía la recuperación de contraseña (si se configuró).
- [ ] Existe un backup y se probó un restore aislado, aunque sea con datos de prueba.
- [ ] El flujo MCP de [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md) funciona: JWKS, discovery, consentimiento, PKCE, `list_connections` y rechazo de audiencia incorrecta.

Registrá el resultado con fecha, commit, dominios y versiones, **sin** tokens, contraseñas, URLs firmadas ni respuestas privadas. Si algo falla, no lo ocultes ni lo marques como aprobado: documentá el fallo y detené la entrega.

## 11. Backups y restore

**La base de datos sola no recupera Storage.** Un backup completo de esta instalación incluye, en el mismo punto temporal:

- la base PostgreSQL completa (incluye Auth y Storage metadata);
- el árbol `$SB/volumes/storage` con los archivos reales;
- `$SB/.env` y `$BASE/app.env`;
- `$BASE/owner.uuid` y `$BASE/mcp-client.json`;
- `public.mcp_settings`, clientes OAuth de Auth y `JWT_KEYS`/`JWT_JWKS` de `$SB/.env`;
- el volumen Docker `supabase_db-config` (claves de cifrado de Postgres);
- los volúmenes de Caddy si querés conservar certificados;
- la revisión exacta del repositorio y el pin de Supabase.

No copies `PGDATA` en caliente como si fuera un backup consistente. No restaures sobre producción sin un plan. El procedimiento y el restore **no están probados** en esta release.

El runbook completo, con comandos y advertencias, está en **[docs/OPERATIONS.md](docs/OPERATIONS.md)**. Probá el restore en un host aislado, sin DNS público ni scheduler, antes de confiar en el backup.

## 12. Actualización

La release **0.1.2 es fresh-only**: no hay una ruta de actualización validada para instalaciones existentes ni para cambiar el pin de Supabase. No ejecutes `bootstrap-fresh.py` sobre una base con datos.

Si ya tenés una instalación 0.1.1 y decidís aplicar la migración nueva de vínculos, seguí la ventana de mantenimiento de [docs/OPERATIONS.md](docs/OPERATIONS.md#71-migración-de-vínculos-nn-de-guiones-012): pausá app, tick y MCP, aplicá **solo** `20261209215901_content_item_script_links.sql` y ejecutá el chequeo de mismatch antes de reanudar escrituras. No es un upgrade soportado por sí mismo.

Para una versión posterior:

1. Leé el changelog y el README de esa release.
2. Hacé un backup completo y probá el restore.
3. Compará las migraciones nuevas y aplicá solo las pendientes, en orden, con `psql -X -v ON_ERROR_STOP=1`.
4. Revisá cambios de Compose, imágenes y variables antes de recrear servicios.
5. Volvé a ejecutar el smoke.

El runbook de actualización, rollback y rotación está en [docs/OPERATIONS.md](docs/OPERATIONS.md).

## 13. Limitaciones conocidas

- **Instagram:** 0.1.2 solo soporta una app **existente** de Meta con Instagram Login. Las apps nuevas usan Unified Login y no son compatibles; sin app existente, Instagram no se conecta, lee ni publica.
- **No se ejecutó un despliegue real** de esta combinación en un VPS. El smoke de la sección 10 es obligatorio antes de producción.
- **MCP no probado E2E.** 0.1.2 implementa OAuth Server, hook de audiencia, JWKS, clientes privados y consentimiento; seguí [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md). Faltan pruebas reales de discovery, PKCE, consentimiento, refresh, audiencia y `list_connections` en un VPS. Caddy mantiene bloqueados Admin y registro dinámico.
- **SMTP no funciona sin configurar un proveedor.** La recuperación de contraseña no tiene pantalla en la app; se prueba por API.
- **Backups y restore no están probados.** La base sola no recupera Storage.
- **No hay alta disponibilidad, réplicas ni backup automático gestionado.** El stack es de una sola instancia.
- **No hay ruta de upgrade de Supabase** ni de una instalación PG15/17 existente. Esta release es para una instalación nueva.
- **La publicación real** está limitada al piloto de Reels de Instagram y envío a Inbox de TikTok; no hay scheduler de publicaciones.
- **No se entregan cuentas de Supabase Cloud, dominios, DNS ni apps OAuth.** El dueño debe ser titular o administrador de esos recursos.

## 14. Mapa de documentación

- [deploy/self-hosted/README.md](deploy/self-hosted/README.md): guía detallada del stack, comandos, puertos, SQL y smoke.
- [deploy/self-hosted/STATUS.md](deploy/self-hosted/STATUS.md): estado real, MCP y condiciones de aceptación.
- [docs/PROVIDER-SETUP.md](docs/PROVIDER-SETUP.md): Instagram/Meta, TikTok, YouTube y Search Console.
- [docs/OWNER-HANDOFF.md](docs/OWNER-HANDOFF.md): qué se entrega, qué no, seguridad y firma de aceptación.
- [docs/OPERATIONS.md](docs/OPERATIONS.md): backup, restore, rotación de secretos, SMTP, actualización, logs, TLS, firewall e incidentes.
- [RELEASE-0.1.2.md](RELEASE-0.1.2.md): alcance, commit, verificación y limitaciones de la release actual.
- [RELEASE-0.1.1.md](RELEASE-0.1.1.md): release histórica de MCP self-hosted.
- [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md): runbook de MCP self-hosted, clientes OAuth, JWKS y verificación.
- [CHANGELOG.md](CHANGELOG.md): cambios de la versión.
- [PROJECT.md](PROJECT.md): documentación técnica histórica del proyecto (no es la guía de instalación).
- [MCP.md](MCP.md): contrato del MCP. El runbook operativo self-hosted está en [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md).