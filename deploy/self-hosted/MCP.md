# MCP remoto self-hosted — runbook (ContentOS 0.1.2)

Este documento deja el servidor MCP de ContentOS **operativo** en una instalación fresh con Supabase self-hosted en el mismo VPS. Extiende la [guía self-hosted](README.md); no reemplaza el smoke general ni el backup/restore.

**Estado:** implementado en la release 0.1.1-VPS y conservado en 0.1.2-VPS; verificado localmente con tests y un harness SQL. El flujo OAuth completo, JWKS real y consentimiento **no se ejecutaron contra Docker ni un VPS** en esta unidad. Ver [Verificación](#8-verificación) y [Límites](#11-límites).

> No agregues tokens, secretos, client secrets, correos ni datos personales a este archivo, a tickets, capturas o historial. Los ejemplos usan dominios y valores ficticios.

## 1. Qué queda habilitado

- **OAuth Server de Supabase Auth** en `https://API_DOMAIN/auth/v1`: authorize, token, userinfo, JWKS y discovery.
- **Página de consentimiento** en `https://APP_DOMAIN/oauth/consent` (la app ya la implementa).
- **Hook de audiencia** `public.custom_access_token_hook(jsonb)`: si el token tiene `client_id` y existe una fila en `public.mcp_settings`, cambia solo `aud` a la URL exacta de `MCP_SERVER_URL`; en cualquier otro caso devuelve los claims intactos.
- **JWKS / claves asimétricas** generadas con el script oficial del pin de Supabase y conectadas a Auth, REST, Realtime, Storage y Functions.
- **Registro privado de clientes OAuth** desde la red interna de Docker. Caddy sigue bloqueando `/auth/v1/admin` y `/auth/v1/oauth/clients/register`; no se habilita Dynamic Client Registration.
- **Descubrimiento MCP** en `https://APP_DOMAIN/.well-known/oauth-protected-resource/mcp`.

El contrato del servidor (herramientas, scopes y validaciones de la app) está en [MCP.md](../../MCP.md).

## 2. Prerrequisitos

- Release **0.1.2-VPS** (tag `v0.1.2-vps` al publicar; hasta entonces, el commit de `RELEASE-0.1.2.md`) y pin de Supabase `a2e41ea71b65622ee64fc7a6e08030beea6e435d`.
- Linux, Docker Engine, Docker Compose >= 2.24.4, Python 3, git, tar y curl.
- Dos DNS públicos distintos, por ejemplo `app.example.com` (app) y `api.example.com` (API), resolubles desde Internet y desde los contenedores.
- Supabase iniciado con el override de esta release. El servicio `auth` debe ejecutar la versión del pin (`supabase/gotrue` v2.199.0).

Definí las mismas rutas que en la guía principal:

```bash
set -eu
umask 077
REPO="$HOME/contentos-src"
BASE="$HOME/contentos-private"
SB="$BASE/docker"
export CONTENTOS_ENV_FILE="$BASE/app.env"

S=(docker compose --project-directory "$SB" --env-file "$SB/.env" -f "$SB/docker-compose.yml" -f "$REPO/deploy/self-hosted/supabase.override.yaml")
A=(docker compose --project-directory "$REPO" --env-file "$CONTENTOS_ENV_FILE" -f "$REPO/compose.yaml" -f "$REPO/deploy/self-hosted/app.override.yaml")
```

No uses `set -x`, no imprimas `.env`, `docker compose config` ni `docker inspect`.

## 3. Orden recomendado

1. `setup.py init`, `check-mounts` y `check-ports`; arrancar Supabase.
2. `setup.py auth-keys` — genera claves asimétricas/JWKS y recrea los servicios que las verifican.
3. Bootstrap SQL fresco: **44 migraciones**, incluidas `20261209160000_mcp_oauth_hook.sql` y `20261209215901_content_item_script_links.sql`.
4. `setup.py owner` y `setup.py app`; arrancar la app.
5. `setup.py mcp` — configura `public.mcp_settings`.
6. `setup.py mcp-client` — registra un cliente OAuth privado.
7. Verificación (sección 8).
8. Backup de `mcp-client.json`, `mcp_settings` y claves.

`auth-keys` necesita que el stack de Supabase pueda iniciarse (Docker y DB). Si todavía no ejecutaste el `up -d --wait` del paso 2 de la guía, `auth-keys` inicia los servicios que necesita; después completá el arranque con:

```bash
"${S[@]}" up -d --wait --wait-timeout 600
```

## 4. Variables y arquitectura

| Elemento | Valor / ubicación |
|---|---|
| URL del MCP | `MCP_SERVER_URL` = `SITE_URL + "/mcp"` (en `$BASE/app.env`) |
| Recurso protegido | `https://APP_DOMAIN/.well-known/oauth-protected-resource/mcp` |
| Authorization server | `SUPABASE_PUBLIC_URL + "/auth/v1"` |
| Consentimiento | `SITE_URL + "/oauth/consent"` |
| Audience esperada | exactamente `MCP_SERVER_URL` |
| Configuración de audiencia | fila única de `public.mcp_settings` |
| Hook | `public.custom_access_token_hook(jsonb)` |
| Claves/JWKS | `JWT_KEYS` / `JWT_JWKS` en `$SB/.env`; público en `/auth/v1/.well-known/jwks.json` |
| Cliente registrado | `$BASE/mcp-client.json` (0600; puede contener `client_secret`) |

El hook no modifica `iss`, `sub`, `role`, `email`, `session_id` ni otros claims. Solo reemplaza `aud`. Un token sin `client_id` (por ejemplo, una sesión normal de la app) conserva `aud: authenticated` y el MCP lo rechaza.

## 5. Instalación guiada

### 5.1 Init, puertos y arranque

Seguí los pasos 1 y 2 de [README.md](README.md). En resumen:

```bash
python3 "$REPO/deploy/self-hosted/setup.py" init "$SB" "$APP_DOMAIN" "$API_DOMAIN"
python3 "$REPO/deploy/self-hosted/setup.py" check-mounts "$SB"
config=$(mktemp "$BASE/config.XXXXXX")
trap 'rm -f "$config"' EXIT
"${S[@]}" config --format json > "$config"
python3 "$REPO/deploy/self-hosted/setup.py" check-ports supabase "$config" "$SB/.env"
rm -f "$config"
"${S[@]}" up -d --wait --wait-timeout 600
```

El override ya fija:

```yaml
GOTRUE_OAUTH_SERVER_ENABLED: "true"
GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH: "/oauth/consent"
GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION: "false"
GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: "true"
GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI: "pg-functions://postgres/public/custom_access_token_hook"
```

`check-ports` rechaza drift en esas cinco variables además de los puertos y el resto del entorno.

### 5.2 Claves asimétricas y JWKS

```bash
python3 "$REPO/deploy/self-hosted/setup.py" auth-keys "$SB"
```

El comando:

1. exige `$SB/utils/add-new-auth-keys.sh` del pin verificado;
2. ejecuta `sh "$SB/utils/add-new-auth-keys.sh" --update-env` con salida capturada (no imprime claves);
3. recrea **solo** `auth`, `rest`, `realtime`, `storage` y `functions` si existen;
4. imprime que se generaron claves y que verifiques JWKS.

El script upstream escribe `JWT_KEYS`, `JWT_JWKS` y claves opacas en `$SB/.env`, y descomenta las variables JWKS del `docker-compose.yml` del pin. Conservá `$SB/.env` y `$SB/.env.old` en el mismo directorio privado 0700; no los subas al repositorio. Si el comando falla, no imprime stdout/stderr: inspeccioná `$SB` y `docker compose` en privado antes de reintentar.

Verificá JWKS antes de seguir:

```bash
curl -fsS "https://$API_DOMAIN/auth/v1/.well-known/jwks.json" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print("keys:", len(d.get("keys", [])))'
```

Debe mostrar `keys: 1` o más. Si devuelve 404 o una lista vacía, no sigas: Auth no está firmando con las claves nuevas.

### 5.3 Bootstrap fresco: 44 migraciones

Aplicá el bootstrap completo solo sobre una base vacía, igual que la guía principal:

```bash
sql=$(mktemp "$BASE/bootstrap.XXXXXX")
trap 'rm -f "$sql"' EXIT
python3 "$REPO/deploy/bootstrap-fresh.py" > "$sql"
test "$(grep -Ec '^-- [0-9]{8,14}_.*\.sql$' "$sql")" = 44
"${S[@]}" exec -T -e 'PGOPTIONS=-c search_path=public,extensions' db \
  psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < "$sql"
rm -f "$sql"
```

La migración de MCP crea `public.mcp_settings` y `public.custom_access_token_hook(jsonb)`, con permisos solo para `supabase_auth_admin`. La revisión 0.1.2 suma `20261209215901_content_item_script_links.sql`, que crea la tabla puente `public.content_item_scripts` y sus RPCs; esta última se aplica **una sola vez** sobre una base existente y con ventana sin escrituras, según [docs/OPERATIONS.md](../../docs/OPERATIONS.md#71-migración-de-vínculos-nn-de-guiones-012). No edites migraciones históricas ni uses `db push`.

### 5.4 Titular y app

```bash
python3 "$REPO/deploy/self-hosted/setup.py" owner "$SB"
python3 "$REPO/deploy/self-hosted/setup.py" app "$SB"
"${A[@]}" up -d --build --wait --wait-timeout 600
```

`app.env` debe contener `APP_URL=https://APP_DOMAIN` y `MCP_SERVER_URL=https://APP_DOMAIN/mcp`. El comando `mcp` valida esa igualdad exacta antes de escribir en la base.

### 5.5 Configurar `mcp_settings`

```bash
python3 "$REPO/deploy/self-hosted/setup.py" mcp "$SB"
```

Hace un upsert de una sola fila:

```sql
insert into public.mcp_settings (id, server_url)
values (true, 'https://APP_DOMAIN/mcp')
on conflict (id) do update set server_url = excluded.server_url;
```

y confirma con `select server_url from public.mcp_settings`. La URL no es un secreto y es lo único que imprime. Si falla:

> No se pudo configurar mcp_settings; aplicá el bootstrap y verificá que la migración mcp_oauth_hook esté aplicada.

El comando rechaza `MCP_SERVER_URL` distinto de `SITE_URL + "/mcp"`, HTTP, query, fragment, puerto, path extra o host inválido.

### 5.6 Registrar el cliente OAuth

```bash
python3 "$REPO/deploy/self-hosted/setup.py" mcp-client "$SB"
```

Pide por entrada estándar:

- **Nombre** (1 a 100 caracteres).
- **Redirect URI** exacta del cliente: HTTPS, o `http://127.0.0.1`/`http://localhost` con puerto. Sin usuario/password, fragment ni wildcard.
- **Tipo**: `public` (default) o `confidential`.

Ejemplos de sintaxis (no son redirect reales; usá la que genere tu cliente):

```text
Cliente de prueba
https://cliente.example/callback
public
```

```text
Agente confidencial
http://127.0.0.1:3333/callback
confidential
```

El comando llama al Admin interno de Auth desde `supavisor` (`http://auth:9999/admin/oauth/clients`), con `Authorization` y `apikey` en stdin, y escribe `$BASE/mcp-client.json` con permisos 0600 usando creación exclusiva. **Nunca imprime el `client_secret`.** Imprime la ruta y el `client_id`.

Si el request da timeout o respuesta ambigua, no escribe el archivo y avisa que el cliente pudo haberse creado. Inspeccioná Auth en privado antes de reintentar. Si el archivo ya existe, falla a propósito: revocá o renombrá el cliente anterior antes de registrar otro.

Forma del archivo (sin secretos reales):

```json
{
  "client_id": "CLIENT_ID",
  "name": "Agente",
  "redirect_uris": ["https://cliente.example/callback"],
  "authorization_server": "https://api.example.com/auth/v1",
  "mcp_server_url": "https://app.example.com/mcp",
  "token_endpoint_auth_method": "none"
}
```

Para un cliente confidencial agrega `client_secret` y usa `"token_endpoint_auth_method": "client_secret_basic"`. Guardá el archivo como secreto: sin el secret no podés reconstruir la autenticación del cliente; el cliente OAuth sigue existiendo, pero el secret solo se muestra al registrarlo.

### 5.7 Cliente MCP

Usá la configuración que corresponda a tu cliente. Si acepta descubrimiento remoto, basta con la URL del servidor:

| Dato | Valor |
|---|---|
| MCP server URL | `https://APP_DOMAIN/mcp` |
| Authorization server | `https://API_DOMAIN/auth/v1` |
| Resource metadata | `https://APP_DOMAIN/.well-known/oauth-protected-resource/mcp` |
| Scopes | `openid profile email` |
| PKCE | obligatorio, `S256` |
| Cliente público | `client_id`, `token_endpoint_auth_method=none` |
| Cliente confidencial | `client_id` + `client_secret`, `client_secret_basic` |
| Redirect URI | exactamente la registrada |
| Authorization endpoint | `https://API_DOMAIN/auth/v1/oauth/authorize` |
| Token endpoint | `https://API_DOMAIN/auth/v1/oauth/token` |
| Userinfo | `https://API_DOMAIN/auth/v1/oauth/userinfo` |

No actives Dynamic Client Registration. Si tu cliente la exige, no es compatible con esta configuración: registrá el cliente con `mcp-client` y usá el `client_id` fijo.

## 6. Verificación

Ejecutá estas comprobaciones en orden. No imprimas tokens ni secretos.

### 6.1 Discovery y JWKS

```bash
curl -fsS "https://$API_DOMAIN/auth/v1/.well-known/oauth-authorization-server" \
  | python3 -m json.tool
curl -fsS "https://$API_DOMAIN/auth/v1/.well-known/openid-configuration" \
  | python3 -m json.tool
# Variante RFC 8414 con el issuer como path; Envoy la reescribe a Auth.
curl -fsS "https://$API_DOMAIN/.well-known/oauth-authorization-server/auth/v1" \
  | python3 -m json.tool
curl -fsS "https://$API_DOMAIN/auth/v1/.well-known/jwks.json" \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print("keys:", len(d.get("keys", [])))'
curl -fsS "https://$APP_DOMAIN/.well-known/oauth-protected-resource/mcp" \
  | python3 -m json.tool
```

El documento de recurso debe devolver `resource = MCP_SERVER_URL`, `authorization_servers = ["https://API_DOMAIN/auth/v1"]` y scopes `openid`, `profile`, `email`.

### 6.2 Caddy: público permitido, Admin y DCR bloqueados

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "https://$API_DOMAIN/auth/v1/oauth/authorize"
curl -sS -o /dev/null -w '%{http_code}\n' "https://$API_DOMAIN/auth/v1/oauth/userinfo"
for path in /auth/v1/admin/users /auth/v1/admin/oauth/clients /auth/v1/oauth/clients/register; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' "https://$API_DOMAIN$path")
  test "$code" = 404 || { echo "ERROR: $path devolvió $code"; exit 1; }
done
# Paths no canónicos: Caddy normaliza dot-segments/slashes antes de matchear; @blocked debe devolver 404.
for path in /auth/v1//admin/users /auth/v1/./admin/users /auth/v1/x/../admin/users; do
  code=$(curl --path-as-is -sS -o /dev/null -w '%{http_code}' "https://$API_DOMAIN$path")
  test "$code" = 404 || { echo "ERROR: $path devolvió $code"; exit 1; }
done
```

Los dos primeros pueden devolver 400/401 según el método, pero **no 404**; las rutas administrativas y DCR deben devolver 404 desde Caddy. Caddy normaliza dot-segments y slashes duplicados (y decodifica `%2e`/`%2f`) antes de evaluar los matchers; por eso `@blocked` cubre las variantes y devuelve 404. `curl --path-as-is` evita que el cliente las normalice. Medido con Caddy 2.11.9. El consentimiento y el recurso protegido se sirven en el dominio de la app, no en el de la API.

### 6.3 `/mcp` sin token

```bash
curl -sS -D "$BASE/mcp-headers.$$" -o /dev/null "https://$APP_DOMAIN/mcp"
head -n 1 "$BASE/mcp-headers.$$"
grep -i '^www-authenticate:' "$BASE/mcp-headers.$$"
rm -f "$BASE/mcp-headers.$$"
```

Debe ser `401` con un `WWW-Authenticate` que apunte a `/.well-known/oauth-protected-resource/mcp`, scopes `openid profile email`.

### 6.4 Base de datos y hook

```bash
"${S[@]}" exec -T db psql -X -U postgres -d postgres -tAc \
  "select server_url from public.mcp_settings;"
"${S[@]}" exec -T db psql -X -U postgres -d postgres -tAc \
  "select oid::regprocedure from pg_proc where proname='custom_access_token_hook';"
```

La primera línea debe ser exactamente `https://APP_DOMAIN/mcp`. La segunda debe mostrar `custom_access_token_hook(jsonb)`.

### 6.5 Flujo OAuth, consentimiento y `list_connections`

1. Configurá el cliente MCP con el `client_id`/secret y la redirect URI registrada.
2. Iniciá la conexión desde el cliente. Debe abrir el navegador en `https://API_DOMAIN/auth/v1/oauth/authorize`, redirigir a `https://APP_DOMAIN/oauth/consent?authorization_id=...`, pedir login si hace falta y mostrar el nombre del cliente y los scopes.
3. Autorizá. El cliente recibe el código, lo canjea en `/oauth/token` con PKCE y obtiene un access token.
4. Llamá la herramienta `list_connections`. Debe devolver las conexiones de la cuenta titular, no un error de autenticación.
5. En un entorno privado, verificá en el token: `iss = https://API_DOMAIN/auth/v1`, `aud = https://APP_DOMAIN/mcp`, `client_id` presente y `sub` = titular. No pegues el token en la terminal compartida.
6. Dejá que el cliente refresque el token (o reiniciá la conexión). El nuevo access token debe conservar `aud = MCP_SERVER_URL`; el hook se ejecuta también en refresh.
7. Prueba negativa de audiencia: tomá un access token de una sesión normal de la app (aud `authenticated`, sin `client_id`) y usalo contra `/mcp`. Debe devolver `401`/audiencia inválida, no ejecutar herramientas.

Si el consentimiento no aparece, revisá que `SITE_URL` sea el dominio de la app y que `auth` se haya recreado con el override. Si el login funciona pero el token no sirve en `/mcp`, revisá el hook, `mcp_settings` y que el token tenga `client_id`.

### 6.6 Rechazo de audiencia incorrecta sin fabricar tokens

No hace falta firmar un JWT a mano. El caso normal de sesión de app ya tiene `aud: authenticated`; el servidor debe rechazarlo con 401. Si querés una segunda prueba, registrá un cliente con una URL de MCP distinta en una instalación de prueba y comprobá que su token no sirve para este endpoint. No cambies `mcp_settings` en producción para "probar".

## 7. Backup

En el mismo corte que el resto de la instalación:

- **Base PostgreSQL completa**: incluye `public.mcp_settings`, clientes OAuth de Auth y consentimientos.
- **`$BASE/mcp-client.json`**: contiene `client_id` y, si es confidencial, el `client_secret`. Es 0600 y debe ir en el backup cifrado; sin él no se puede recuperar el secret (solo regenerarlo).
- **`$SB/.env`**: incluye `JWT_SECRET`, `JWT_KEYS`, `JWT_JWKS` y claves API. Sin estas claves, los tokens y los servicios no verifican igual.
- **Volumen `supabase_db-config`**: claves de cifrado de PostgreSQL.
- **`$BASE/app.env`**: `MCP_SERVER_URL`, service role y secretos de la app.

El backup y el restore general siguen el runbook de [docs/OPERATIONS.md](../../docs/OPERATIONS.md). Un restore que cambia las claves/JWKS invalida los access tokens existentes; los clientes registrados y el archivo local siguen existiendo, pero hay que volver a autorizar/renovar. No restaures solo la base sin las claves y el archivo del cliente.

## 8. Verificación ejecutada en esta unidad

| Control | Resultado |
|---|---|
| Tests de `setup.py` | **OK**: 20 tests, 1 skip POSIX; incluye `mcp`, `mcp-client`, `auth-keys`, validación de URL, 0600, fallos y no impresión de secretos. |
| SQL de la migración en PGlite/Postgres efímero | **OK**: 10 comprobaciones (tabla, check, grants, hook con/sin `client_id`, con/sin settings, `supabase_auth_admin`, `anon` deny). Harness local de desarrollo, **no incluido en el repo**; no es reproducible por un tercero sin recrearlo. |
| Bootstrap en copia LF | **OK**: 44 migraciones, guarda `FRESH ONLY`, tablas `mcp_settings` y `content_item_scripts` presentes; SQL sin CR. |
| Flujo OAuth real, consentimiento, JWKS real, `list_connections` | **No ejecutado**: requiere Docker/VPS y un cliente MCP real. |
| `caddy validate` | **OK** con Caddy 2.11.9: configuración válida. Emite un warning de formato (tabs vs. espacios), no de sintaxis. |

## 9. Troubleshooting

| Síntoma | Causa probable | Acción |
|---|---|---|
| `/auth/v1/oauth/authorize` 404 | Override no aplicado o `auth` no recreado | `"${S[@]}" up -d --force-recreate auth`; verificar `check-ports`. |
| JWKS vacío/404 | `auth-keys` no corrió o el script no descomentó JWKS | Revisar `$SB/.env`, `docker-compose.yml`, logs de `auth`; volver a correr `auth-keys`. |
| `mcp-client` 404/400 | OAuth Server deshabilitado o body rechazado | Verificar las 5 variables OAuth/hook; recrear `auth`; revisar que el cliente sea `public`/`confidential` válido. |
| `mcp` falla | Bootstrap no aplicado o migración ausente | Aplicar el bootstrap 44; verificar `mcp_oauth_hook`. |
| `/mcp` 401 con token OAuth | `aud` distinto, `iss` distinto, sin `client_id` o usuario no allowlisted | Verificar hook, `mcp_settings`, `MCP_SERVER_URL`, `ALLOWED_USER_ID`. |
| Consentimiento en loop | `SITE_URL` no es el dominio de la app o sesión no allowlisted | Corregir `SITE_URL`, recrear `auth` y la app; iniciar sesión con el titular. |
| Tokens dejan de servir tras restore | Claves/JWKS distintos | Restaurar `$SB/.env` y `supabase_db-config` del mismo corte; volver a autorizar. |
| Cliente confidencial sin secret | El secret solo se muestra al registrar | Regenerarlo desde el Admin interno de Auth en la red privada o registrar un cliente nuevo. |

## 10. Seguridad

- El MCP sigue siendo **monousuario**: la allowlist de la app limita el acceso al titular. No conectes cuentas de terceros.
- El hook cambia `aud` para **cualquier** cliente OAuth mientras exista la fila de `mcp_settings`. No registres clientes OAuth ajenos al MCP en esta instancia.
- Caddy no publica Admin ni DCR. No abras esas rutas "temporalmente".
- `/mcp` valida firma, `iss`, `aud`, `client_id`, vencimiento y allowlist. No confíes en un token sin verificar el JWKS.
- El rate limit del MCP depende de `UPSTASH_REDIS_REST_URL`/`TOKEN`; si no está configurado, la app lo desactiva y lo advierte en logs. No es parte de este runbook.
- Los secretos viven en `$SB/.env`, `$BASE/app.env` y `$BASE/mcp-client.json`. No los pases por argv, tickets ni historial.

## 11. Límites

- **No hay prueba E2E en VPS real** de OAuth, consentimiento, refresh ni `list_connections`.
- **Sin Dynamic Client Registration** y sin UI de administración de clientes en esta release.
- **Un solo MCP** por instalación: `mcp_settings` tiene una fila y `aud` es una sola URL.
- **Restore no validado** en esta unidad; las claves y el archivo del cliente son parte del backup.
- **La app no rate-limita** si faltan Upstash; es una decisión de despliegue, no de este runbook.
