# ContentOS + Supabase en un VPS (fresh, release 0.1.2)

Esta ruta prepara **una instalación nueva**, no actualiza ni migra datos. No la uses sobre una instancia existente. No se ejecutó un despliegue real de esta combinación, ni se probaron restore, login, Storage, OAuth o MCP extremo a extremo: hacé primero el smoke completo en un VPS Linux descartable. No hay garantía de disponibilidad ni de seguridad operativa hasta completar esas pruebas.

## Estado de la release 0.1.2

**Experimental.** El paquete y sus scripts están preparados, pero el stack completo no se ejecutó en un VPS real. En esta release:

- **MCP tiene las piezas implementadas** (OAuth Server, hook de audiencia, JWKS, clientes privados, consentimiento y comandos de configuración), pero el flujo completo **no se probó E2E** en un VPS. Ver [STATUS.md](STATUS.md) y el runbook [MCP.md](MCP.md).
- **SMTP no funciona sin configurar un proveedor.** La recuperación de contraseña no tiene pantalla en la app; se prueba por API. Ver la sección [SMTP](#smtp) de esta guía.
- **Backup y restore no están probados.** La base sola no recupera Storage. Ver [docs/OPERATIONS.md](../../docs/OPERATIONS.md).
- **No hay ruta de actualización** para una instalación existente ni para cambiar el pin de Supabase. 0.1.2 es fresh-only; la migración de vínculos de guiones se documenta como ventana de mantenimiento, no como upgrade soportado.

La guía de recorrido completo, requisitos y aceptación está en el [README de la release](../../README.md). Antes de entregar, leé [docs/OWNER-HANDOFF.md](../../docs/OWNER-HANDOFF.md).

## Requisitos y límites

Linux, Git, Python 3 estándar, Docker Engine y Compose >= 2.24.4 (por `!reset` y `!override`), tar, dos DNS públicos distintos y TCP 80/443 abiertos (UDP 443 opcional). El usuario debe poder administrar Docker; ese acceso equivale a root y permite leer secretos. No ejecutes con `set -x`, ni muestres `.env`, `docker compose config` o inspecciones de contenedores en logs. Nunca subas secretos al repo. Ejecutá cada bloque como el mismo usuario en una shell privada y detenete ante cualquier error. Necesitás red y memoria/disco suficientes para todas las imágenes oficiales.

Ambos nombres deben resolver al VPS desde Internet **y desde contenedores**; verificá DNS, firewall y hairpin/NAT. No alias Docker del dominio hacia Envoy: el navegador, SSR de app y proxy deben alcanzar Auth por HTTPS; Storage firma URLs para clientes y proveedores con ese mismo origen público. Caddy es el único publicador, no abras Studio, DB, pooler ni puerto 3000. El pin es Supabase oficial `a2e41ea71b65622ee64fc7a6e08030beea6e435d`; el override fija Postgres 17.11 por digest de imagen (en lugar de 17.6 upstream). **Esa combinación no fue probada**. No sirve para upgrade PG15/17 existente.

## 1. Checkout LF y archivo oficial verificado

Cloná esta release explícitamente con LF (el repositorio puede ser privado; usá su URL y ref autorizados, fijá la revisión de release en tu procedimiento). `bootstrap-fresh.py` valida hashes de bytes y falla con migraciones CRLF: no ignores la guarda ni edites migraciones históricas.

```sh
set -eu
git -c core.autocrlf=false clone URL_DEL_REPOSITORIO contentos
cd contentos
git -c core.autocrlf=false checkout REF_DE_RELEASE
python3 deploy/bootstrap-fresh.py > /dev/null
```

La URL y ref anteriores son datos a suministrar, no defaults. Definí dos dominios reales y una carpeta privada **que no exista**, fuera del repo. Las asignaciones siguientes son ejemplos de sintaxis: sustituí las dos cadenas y la ruta por tus valores antes de ejecutar; no dejes los dominios del ejemplo.

```bash
set -eu
umask 077
REPO="$PWD"
BASE="$HOME/contentos-private"
APP_DOMAIN=app.tu-dominio-real.com
API_DOMAIN=api.tu-dominio-real.com
mkdir -m 700 "$BASE"                    # falla si ya existe
git init --bare "$BASE/upstream.git"
git --git-dir="$BASE/upstream.git" fetch --depth=1 https://github.com/supabase/supabase.git a2e41ea71b65622ee64fc7a6e08030beea6e435d
test "$(git --git-dir="$BASE/upstream.git" rev-parse 'FETCH_HEAD^{commit}')" = a2e41ea71b65622ee64fc7a6e08030beea6e435d
git -c core.autocrlf=false --git-dir="$BASE/upstream.git" archive FETCH_HEAD docker > "$BASE/upstream.tar"
(umask 022; tar -xf "$BASE/upstream.tar" -C "$BASE")
printf '%s\n' a2e41ea71b65622ee64fc7a6e08030beea6e435d > "$BASE/supabase-commit.txt"
rm "$BASE/upstream.tar"
SB="$BASE/docker"
python3 "$REPO/deploy/self-hosted/setup.py" init "$SB" "$APP_DOMAIN" "$API_DOMAIN"
stat -c '%a %n' "$BASE" "$SB/.env"
test "$(stat -c '%a' "$BASE")" = 700
test "$(stat -c '%a' "$SB/.env")" = 600
python3 "$REPO/deploy/self-hosted/setup.py" check-mounts "$SB"
```

Git verifica los objetos contra el hash de commit solicitado antes de crear el archivo; se archiva ese commit, no una rama mutable. La subshell usa 022 solo para extraer fuentes de binds legibles por usuarios no root, sin cambiar el umask privado de la shell. `stat` debe mostrar `700` para BASE y `600` para `.env`; detenete si no coincide. `check-mounts` comprueba modos y lee un byte sin mostrar contenido de los SQL/config estáticos y funciones del pin; exige lectura para otros y acceso a directorios de funciones. No abre secretos ni garantiza ACL, SELinux, propiedad/escritura de datos o acceso real de contenedores; verificá esos aspectos en el smoke, sin publicar contenido. `setup.py` reemplaza secretos de la plantilla fijada con `secrets` y JWT HS256 HMAC; no usa el generador upstream que los imprime/pasa en argv. Los tokens legacy vencen a los 10 años; planificá rotación coordinada. Las claves nuevas asimétricas no se activan. No se configura SMTP funcional: recuperación/invitaciones por mail requieren SMTP real y pruebas posteriores; la contraseña inicial se elige en paso 4. La ruta y sus env son privados (0700/0600); protegé también backups, terminal y cuenta del host.

## 2. Validar puertos y arrancar Supabase

No corras otros overrides ni cambies las rutas después de validar. JSON contiene secretos: archivo temporal privado, jamás imprimir. Se falla cerrado si aparece **cualquier** puerto publicado en Supabase, incluso por drift de upstream. El nombre de proyecto `supabase` upstream y sus nombres de contenedor son fijos: requiere host sin otro stack homónimo.

```bash
S=(docker compose --project-directory "$SB" --env-file "$SB/.env" -f "$SB/docker-compose.yml" -f "$REPO/deploy/self-hosted/supabase.override.yaml")
```

Este bloque requiere **bash**; continuá en bash (si se inició otra shell, repetí las variables anteriores en bash). Luego:

```bash
set -eu
umask 077
config=$(mktemp "$BASE/config.XXXXXX")
trap 'rm -f "$config"' EXIT
"${S[@]}" config --format json > "$config"
python3 "$REPO/deploy/self-hosted/setup.py" check-ports supabase "$config" "$SB/.env"
rm -f "$config"
docker network create contentos-supabase-gateway
"${S[@]}" up -d --wait --wait-timeout 600
```

Si la red ya existe, detenete e investigá; no adoptes una red ajena automáticamente. `--wait` exige salud de servicios con healthcheck y arranque del resto, no verifica negocio. Ante error no borres volúmenes ni repitas a ciegas. El archivo `.env` upstream incluye parámetros de servicios deshabilitados; el override cierra signup, anónimos y teléfono. Studio queda inaccesible desde Internet (para mantenimiento usá acceso privado seguro).

## 2.1 Claves asimétricas y JWKS (necesarias para MCP)

Después de que el stack arranque, generá el par de claves oficial y recreá solo los servicios que verifican JWKS:

```bash
python3 "$REPO/deploy/self-hosted/setup.py" auth-keys "$SB"
curl -fsS "https://$API_DOMAIN/auth/v1/.well-known/jwks.json" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print("keys:", len(d.get("keys", [])))'
```

`auth-keys` ejecuta `$SB/utils/add-new-auth-keys.sh --update-env` sin imprimir su salida, y recrea `auth`, `rest`, `realtime`, `storage` y `functions` si existen. Las claves quedan en `$SB/.env`. El runbook completo, incluido el consentimiento OAuth y el registro de clientes, está en [MCP.md](MCP.md).

## 3. SQL fresco: generar completo, luego aplicar

Solo tras el arranque saludable de Auth y Storage. El bootstrap de 0.1.2 incluye **44 migraciones**, entre ellas `20261209160000_mcp_oauth_hook.sql` (tabla `mcp_settings` y hook de audiencia) y `20261209215901_content_item_script_links.sql` (tabla puente de guiones y piezas):

```bash
sql=$(mktemp "$BASE/bootstrap.XXXXXX")
trap 'rm -f "$config" "$sql"' EXIT
"${S[@]}" exec -T -e 'PGOPTIONS=-c search_path=public,extensions' db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
  if (select count(*) from pg_namespace where nspname in ('public', 'extensions')) <> 2
     or exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
                where e.extname in ('vector', 'pgcrypto', 'pg_trgm')
                  and n.nspname not in ('public', 'extensions')) then
    raise exception 'Required schemas missing or extension outside bootstrap search_path';
  end if;
end $$;
SQL
python3 "$REPO/deploy/bootstrap-fresh.py" > "$sql"
test -s "$sql"
"${S[@]}" exec -T -e 'PGOPTIONS=-c search_path=public,extensions' db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < "$sql"
rm -f "$sql"
```

Se usa el rol administrador `postgres` dentro del contenedor, sin credenciales en argv; psql recibe SQL por stdin. `PGOPTIONS` se pasa solo al proceso `psql` de cada exec, no cambia el servicio ni el rol. La guarda comprueba ambos esquemas y que las extensiones ya instaladas usadas por migraciones estén en el search_path; si aún no existen, las crea el bootstrap. El generador valida lista y hashes antes de emitir una transacción, que rechaza relaciones existentes en `public`. Si falla, detenerse: no aplicar un archivo parcial ni forzar ni asumir éxito. Conservar la revisión y el manifiesto completo de migraciones; el bootstrap no escribe el historial de Supabase, no ejecutar `db push` ciegamente. Tras un fallo verificar manualmente la transacción y estado de DB antes de cualquier reintento.

## 4. Primer titular y app

Elegí email y contraseña en prompts privados, no en argv. La herramienta solicita Auth Admin **directamente en la red privada** desde `supavisor` mediante curl config por stdin, confirma email en API y solo guarda UUID en `owner.uuid`. Si la respuesta falla o es ambigua, puede haberse creado el usuario: inspeccioná Auth privadamente antes de reintentar; no abras signup ni edites internals de Auth por SQL. Guardá la contraseña en un gestor externo. El API Admin nunca queda abierto en Caddy.

```bash
python3 "$REPO/deploy/self-hosted/setup.py" owner "$SB"
python3 "$REPO/deploy/self-hosted/setup.py" app "$SB"
export CONTENTOS_ENV_FILE="$BASE/app.env"
A=(docker compose --project-directory "$REPO" --env-file "$CONTENTOS_ENV_FILE" -f "$REPO/compose.yaml" -f "$REPO/deploy/self-hosted/app.override.yaml")
"${A[@]}" config --format json > "$config"
python3 "$REPO/deploy/self-hosted/setup.py" check-ports app "$config" "$CONTENTOS_ENV_FILE"
rm -f "$config"
"${A[@]}" up -d --build --wait --wait-timeout 600
```

La app tiene `ALLOWED_USER_ID` canónico y `CONTENTOS_ENABLE_SIGNUP=false`; URL pública e interna de Supabase son el **mismo** origen HTTPS, y `NEXT_PUBLIC_*` se incorpora al build. Actualizá integraciones opcionales editando `app.env` con permisos 0600, sin reutilizar API keys entre dominios; reconstruí si cambia una variable pública. Compose del tick comparte `CRON_SECRET` y corre cada minuto, pero eso no prueba el scheduler. Nunca configures `CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED=true` sin verificar media, alcance y autorización como indica el README principal.

La validación de puertos compara la configuración resultante exacta (solo proxy TCP 80/443 y UDP 443); igualmente inspeccioná las publicaciones **reales** del daemon sin volcar variables y comprobá firewall exterior. Compose config no detecta otro proceso/stack que publique puertos. Caddy obtiene TLS cuando ambos DNS y puertos son accesibles; conservá sus volúmenes. El healthcheck `/login` no prueba DB ni integraciones.

## SMTP

La instalación deja SMTP **no funcional** a propósito: `setup.py init` escribe `SMTP_HOST=localhost` y credenciales aleatorias. Sin un proveedor real no se envían invitaciones ni recuperación de contraseña. Configuralo antes de entregar.

1. Editá `$SB/.env` con un editor seguro; el archivo debe seguir en `0600`. Reemplazá:

   ```dotenv
   SMTP_HOST=smtp.example.com
   SMTP_PORT=587
   SMTP_USER=usuario-del-proveedor
   SMTP_PASS=clave-o-app-password
   SMTP_ADMIN_EMAIL=no-reply@example.com
   SMTP_SENDER_NAME=ContentOS
   ```

   No pongas credenciales reales en el repositorio, tickets, capturas ni historial. `SMTP_ADMIN_EMAIL` debe ser un remitente autorizado por el proveedor.

2. Recreá **solo** `auth` para que lea el entorno. `restart` no vuelve a leer el archivo:

   ```bash
   "${S[@]}" up -d --force-recreate auth
   "${S[@]}" logs --tail=50 auth
   ```

3. Probá `POST /auth/v1/recover` con la anon key leída del `.env`, sin imprimirla ni pasarla por argv. La app no tiene pantalla de recuperación en esta versión. El endpoint devuelve `200` exista o no el usuario; revisá la bandeja y spam. Hay límite de frecuencia (60 s por defecto).

Usá el puerto STARTTLS del proveedor (normalmente 587). La versión de Auth de este stack no configura TLS implícito para 465, y muchos VPS bloquean el puerto 25 saliente. Si el correo no llega, revisá DNS, credenciales, firewall de salida y logs sin volcar secretos. El procedimiento ampliado está en [docs/OPERATIONS.md](../../docs/OPERATIONS.md#smtp).

## 5. Smoke Linux reproducible (instancia descartable)

En un VPS Linux nuevo con DNS públicos propios y Docker corriendo, seguí **una vez, en orden**, los pasos 1–4 completos; no ejecutes contra datos existentes. Luego comprobá desde fuera: HTTPS de ambos nombres; login con titular y dashboard; signup público y `/auth/v1/admin/*` rechazados; carga y descarga de objeto privado y URL firmada accesible externamente sin hacer público el bucket; puertos reales solo Caddy. Si creás privadamente un segundo usuario solo en esta instancia descartable, verificá que no acceda al área ni a los datos legacy del titular: `ALLOWED_USER_ID` controla la guarda legacy, pero las políticas pueden permitirle tener su propio workspace y no exigen ausencia total de acceso a la app ni a datos propios. Regenerá el SQL en un archivo privado como en el paso 3 (el original fue borrado), y comprobá que su segunda aplicación falle **específicamente** por la guarda `FRESH ONLY`, sin alterar datos; luego borrá el archivo privado. No pruebes publicación real sin autorización explícita. Registrá resultados sin tokens, passwords, URLs firmadas ni respuestas privadas. Este smoke **no se ejecutó aquí**.

```bash
sql=$(mktemp "$BASE/bootstrap.XXXXXX")
err=$(mktemp "$BASE/bootstrap-error.XXXXXX")
trap 'rm -f "$config" "$sql" "$err"' EXIT
python3 "$REPO/deploy/bootstrap-fresh.py" > "$sql"
test -s "$sql"
if "${S[@]}" exec -T -e 'PGOPTIONS=-c search_path=public,extensions' db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < "$sql" > /dev/null 2> "$err"; then
  echo 'ERROR: fresh-only no rechazó la segunda aplicación' >&2; exit 1
fi
grep -Fq 'FRESH ONLY: public schema already contains relations; aborting' "$err"
rm -f "$sql" "$err"
```

## Backups y recuperación

DB sola no recupera archivos. Con mantenimiento coordinado y escrituras detenidas, respaldá de forma consistente la base completa (incluyendo Auth/Storage, `public.mcp_settings`, clientes OAuth y roles según procedimiento PostgreSQL/Supabase), `$SB/volumes/storage` (contenido real), `$SB/.env` (con `JWT_KEYS`/`JWT_JWKS`), `$BASE/app.env`, `$BASE/owner.uuid`, `$BASE/mcp-client.json`, configuración y revisión exacta; incluí volumen Docker `supabase_db-config` (claves de cifrado PostgreSQL) y volúmenes de Caddy. Cifrá backups fuera del host, restringí acceso y probá restauración aislada, incluyendo login, secretos de cifrado y objetos Storage. Mantené DB y archivos del mismo punto temporal. No copies PGDATA vivo como backup consistente; usá backup PostgreSQL soportado y no restaures sobre producción sin plan. El procedimiento de restore y su compatibilidad aún **no se probaron**. El runbook operativo, con las advertencias y los pasos de aislamiento, está en [docs/OPERATIONS.md](../../docs/OPERATIONS.md#backup-y-restore).

Para ensayar recuperación en otro host aislado, sin tráfico público ni scheduler: prepará la misma revisión y los mismos binarios/imágenes; restaurá los dos `.env` y `owner.uuid` en las mismas rutas privadas con permisos 0600 y directorio 0700, sin regenerar JWT ni claves de cifrado. Restaurá el backup PostgreSQL con el método compatible con el formato elegido, incluyendo roles y esquemas; restaurá también `supabase_db-config` y el árbol `volumes/storage` correspondiente al mismo corte, preservando propiedad y permisos de archivos. Restaurá los volúmenes de Caddy si conservás sus dominios. Reconfigurá DNS y redes solo después de verificar la instalación aislada y proteger secretos; no ejecutes `bootstrap-fresh.py` ni la creación del titular sobre esa base restaurada. Verificá login, descifrado, DB y descarga de objetos antes de habilitar tráfico/tick. El comando exacto de restore depende del tipo de backup elegido y no está validado aquí.

## MCP: operativo tras los pasos

La release 0.1.2 conserva el MCP de 0.1.1: OAuth Server en Auth, hook de audiencia, JWKS/claves asimétricas, registro privado de clientes y comandos `mcp`, `mcp-client` y `auth-keys`. El flujo completo **no se probó E2E en un VPS real**: seguí [MCP.md](MCP.md) en orden y verificá JWKS, discovery, consentimiento, PKCE, audiencia, refresh y `list_connections`.

Caddy mantiene bloqueados `/auth/v1/admin/*` y `/auth/v1/oauth/clients/register`; no habilites Dynamic Client Registration ni Admin como atajo. El contrato del endpoint sigue en [MCP.md](../../MCP.md).
