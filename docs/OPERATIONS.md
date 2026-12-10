# Operaciones — ContentOS 0.1.2 en VPS

Este runbook es para quien mantiene una instalación **self-hosted** de ContentOS con Supabase en el mismo VPS. No reemplaza el smoke ni una prueba real de restore. La release 0.1.2 es **fresh-only**: no hay una ruta de actualización validada para instalaciones existentes ni para cambiar el pin de Supabase.

> **Regla de oro:** no ejecutes comandos destructivos ni de restore sobre producción sin un backup verificado y una ventana de mantenimiento. Si un paso no está probado, probalo primero en un host aislado. No pegues secretos en tickets, chats, capturas ni historial.

## 1. Convenciones y rutas

Definí estas variables en una shell privada, como el mismo usuario que administra Docker:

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

No ejecutes con `set -x`, no imprimas `.env`, no vuelques `docker compose config` ni `docker inspect` en logs. El acceso al daemon Docker equivale a root y permite leer los secretos de runtime.

Rutas importantes:

| Ruta | Contenido |
|---|---|
| `$REPO` | Checkout de la release, Compose de la app y scripts. |
| `$BASE/upstream.git`, `$BASE/supabase-commit.txt` | Pin verificado de Supabase. |
| `$SB` | Directorio `docker` extraído del pin; contiene el `.env` de Supabase (incluye `JWT_KEYS`/`JWT_JWKS`). |
| `$SB/volumes/storage` | Objetos reales de Storage. |
| `$SB/volumes/db/data` | PGDATA. **No copiar en caliente como backup.** |
| `$BASE/app.env` | Secretos de la app: service role, cifrado de conexiones, cron. |
| `$BASE/owner.uuid` | UUID del único titular. |
| `$BASE/mcp-client.json` | Cliente OAuth privado del MCP; 0600 y puede contener `client_secret`. |
| Volumen `supabase_db-config` | Claves de cifrado de Postgres (pgsodium). |
| Volúmenes `*_caddy_data`, `*_caddy_config` | Certificados y estado de Caddy. |

## 2. Rutina de control

Comprobaciones sin secretos:

```bash
"${A[@]}" ps
"${S[@]}" ps
docker compose ls
df -h
docker system df
```

- Todos los servicios deben estar `running`/`healthy`; el healthcheck de la app solo prueba `/login`.
- `docker compose ls` muestra el proyecto de la app y el proyecto `supabase`.
- `df -h` debe tener margen para imágenes, PGDATA, Storage y backups. Un disco lleno puede corromper la operación.
- `docker system df` es solo lectura. No ejecutes `docker system prune` en producción sin revisar qué volúmenes borra.

Logs útiles, sin volcar entornos:

```bash
"${A[@]}" logs --tail=100 app proxy tick
"${S[@]}" logs --tail=100 auth storage db
```

No registres tokens, cookies, URLs firmadas, cuerpos de correo, claves de OAuth ni contraseñas. Si necesitás depurar SMTP, usá los logs de `auth` sin activar logging de cuerpos en producción.

## 3. TLS, DNS y firewall

- Caddy publica TCP 80, TCP 443 y UDP 443. No debe publicar 3000, 5432, 6543, 8000, 54323 ni Studio.
- Los dos nombres (`APP_DOMAIN` y `API_DOMAIN`) deben resolver al VPS desde Internet y desde los contenedores. Hairpin/NAT roto es una causa típica de fallos de Auth y Storage.
- Caddy renueva certificados. Conservá `caddy_data` y `caddy_config`; si los borrás, puede volver a emitir y chocar con límites de ACME.
- Si usás Cloudflare, usá SSL/TLS **Full (strict)** y verificá que las reglas no rompan POST, webhooks, `Range` ni callbacks. Para diagnóstico, DNS-only es una alternativa más simple.
- Docker puede saltear reglas de `ufw`. Verificá el firewall del proveedor y las publicaciones reales:

```bash
ss -lntup
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

No expongas el daemon Docker por TCP. El acceso administrativo debe ser SSH por clave, restringido por origen, con 2FA cuando el proveedor lo permita.

## 4. Backup y restore

### 4.1 Qué debe incluir un backup

La base sola **no** recupera Storage. Un backup completo de esta instalación incluye, en el mismo punto temporal:

1. Dump PostgreSQL completo: base `postgres` (incluye Auth, Storage metadata, clientes OAuth y `public.mcp_settings`) y roles/globales.
2. Árbol `$SB/volumes/storage` con los objetos reales.
3. `$SB/.env` y `$BASE/app.env`; `$SB/.env` incluye `JWT_KEYS`/`JWT_JWKS`.
4. `$BASE/owner.uuid` y `$BASE/mcp-client.json` (0600; puede contener el secret del cliente MCP).
5. Volumen Docker `supabase_db-config` (claves de cifrado de Postgres).
6. Volúmenes de Caddy, si querés conservar certificados.
7. Revisión exacta del repositorio y pin de Supabase.
8. Manifiesto con fecha, host, versiones y checksums.

No copies `$SB/volumes/db/data` en caliente. Un `tar` de PGDATA vivo no es un backup consistente. Usá `pg_dump`/`pg_dumpall` o un método PostgreSQL soportado.

### 4.2 Procedimiento de backup con escrituras detenidas

Coordiná una ventana de mantenimiento. El objetivo es que no haya escrituras de la app mientras se copian la base y Storage. Detené app y tick; si necesitás consistencia estricta, detené también los servicios de Supabase que puedan escribir, dejando `db` arriba. Verificá los nombres con `"${S[@]}" config --services`.

```bash
set -eu
umask 077
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST="/srv/backups/contentos/$STAMP"
install -d -m 700 -p "$DEST"

# 1. Detener escritores de la app
"${A[@]}" stop app tick

# 2. Manifiesto (sin secretos)
{
  date -u
  hostname
  git -C "$REPO" rev-parse HEAD
  cat "$BASE/supabase-commit.txt"
  docker compose version
} > "$DEST/manifest.txt"

# 3. Base completa y roles
"${S[@]}" exec -T db pg_dump -U postgres -d postgres --format=custom > "$DEST/db-postgres.dump"
"${S[@]}" exec -T db pg_dumpall -U postgres --roles-only > "$DEST/roles.sql"

# 4. Archivos reales de Storage
tar --numeric-ids -C "$SB/volumes" -cpf "$DEST/storage.tar" storage

# 5. Secretos y titular
install -m 600 "$SB/.env" "$DEST/supabase.env"
install -m 600 "$BASE/app.env" "$DEST/app.env"
install -m 600 "$BASE/owner.uuid" "$DEST/owner.uuid"
[ ! -f "$BASE/mcp-client.json" ] || install -m 600 "$BASE/mcp-client.json" "$DEST/mcp-client.json"

# 6. Claves de cifrado de Postgres
docker run --rm -v supabase_db-config:/src:ro -v "$DEST":/backup alpine:3.20 \
  tar --numeric-ids -C /src -cpf /backup/db-config.tar .

# 7. Certificados de Caddy: verificá primero los nombres exactos
docker volume ls --format '{{.Name}}' | grep -E 'caddy_(data|config)$'
```

Si el paso 7 muestra exactamente los volúmenes de esta instalación, respaldalos uno por uno (no adivines si hay más de un proyecto):

```bash
for v in $(docker volume ls --format '{{.Name}}' | grep -E 'caddy_(data|config)$'); do
  docker run --rm -v "$v":/src:ro -v "$DEST":/backup alpine:3.20 \
    tar --numeric-ids -C /src -cpf "/backup/$v.tar" .
done
```

Cerrá el backup con checksums y volvé a levantar la app:

```bash
sha256sum "$DEST"/* > "$DEST/SHA256SUMS"
"${A[@]}" start app tick
```

Si `start` no vuelve a levantar los contenedores, usá `"${A[@]}" up -d --wait app tick`; no borres volúmenes.

El directorio contiene secretos y datos personales. Cifralo antes de sacarlo del host y guardá la clave de cifrado en otro lugar. Un ejemplo con `age` (si está instalado; no es obligatorio):

```bash
tar -C /srv/backups/contentos -cpf - "$STAMP" | age -r EDAD_PUBLICA > "/srv/backups/contentos-$STAMP.tar.age"
```

No borres el backup anterior hasta verificar el nuevo y probar al menos `pg_restore --list`. Mantené retención fuera del host y una copia offline.

### 4.3 Restore aislado

**Este procedimiento no está validado.** Los comandos exactos dependen del formato de dump y de la versión de Postgres. Probalo en un host descartable, sin DNS público, sin tráfico y sin scheduler, antes de confiar en él.

1. Prepará un host aislado con la **misma revisión** de ContentOS, el mismo pin de Supabase y las mismas imágenes.
2. Restaurá `$SB/.env`, `$BASE/app.env`, `$BASE/owner.uuid` y `$BASE/mcp-client.json` (si existe) en las mismas rutas privadas, con `0600` y directorios `0700`. No regeneres JWT, claves asimétricas/JWKS, claves de cifrado ni `owner.uuid`.
3. Restaurá el volumen `supabase_db-config` y el árbol `volumes/storage` del mismo corte, preservando propiedad y permisos.
4. Restaurá los roles y el dump PostgreSQL con el método compatible con tu formato. El clúster nuevo de la imagen ya crea roles base: revisá el SQL de roles antes de aplicarlo y no lo ejecutes a ciegas. Si el dump es custom, `pg_restore --list` primero; si es SQL plano, revisá el encabezado y usá `ON_ERROR_STOP`.
5. Restaurá los volúmenes de Caddy solo si conservás los mismos dominios.
6. Levantá Supabase y después la app. No ejecutes `bootstrap-fresh.py` ni `setup.py owner` sobre la base restaurada.
7. Verificá login, descifrado de credenciales OAuth, lectura de DB y descarga de un objeto de Storage. Recién después reconectá DNS o tráfico.

Un restore de DB sin `volumes/storage` deja filas que apuntan a archivos inexistentes. Un restore de Storage sin DB deja archivos huérfanos. Mantené ambos del mismo punto temporal y probá los dos.

### 4.4 Prueba de restore mínima

- `pg_restore --list "$DEST/db-postgres.dump"` muestra objetos y no está truncado.
- `sha256sum -c "$DEST/SHA256SUMS"` pasa en el host de restore.
- `tar -tf "$DEST/storage.tar" | head` lista objetos.
- El login del titular funciona contra la copia aislada.
- Una descarga de Storage funciona y una credencial OAuth existente se descifra.
- El MCP responde: JWKS presente, `/mcp` sin token 401 y un cliente autorizado puede llamar `list_connections`.
- El restore se hizo sin acceder a producción y sin reutilizar el DNS.

## 5. Rotación de secretos

| Secreto | Dónde vive | Efecto de rotarlo | Procedimiento |
|---|---|---|---|
| `CONNECTION_ENCRYPTION_SECRET` | `$BASE/app.env` | Las credenciales OAuth existentes quedan ilegibles. | Planificá reconectar todas las cuentas. Reemplazá, recreá app/tick y verificá. No hay doble clave. |
| `CRON_SECRET` | `$BASE/app.env` | El tick deja de autenticar hasta recrear app y tick. | Reemplazá, recreá app y tick, verificá un tick. Si hay scheduler externo, actualizalo. |
| `SMTP_PASS` | `$SB/.env` | Auth no envía correo hasta recrear. | Rotá en el proveedor, actualizá, recreá `auth`, probá recuperación. |
| Secretos OAuth | `$BASE/app.env` | La conexión falla hasta reconectar. | Rotá en el portal, actualizá, recreá app/tick, reconectá y probá. |
| `JWT_SECRET` / claves `anon` y `service_role` | `$SB/.env` y `$BASE/app.env` | Invalida sesiones y puede romper todos los servicios. | Rotación coordinada de Supabase; no es un cambio de una variable. No lo hagas sin procedimiento probado. |
| `JWT_KEYS` / `JWT_JWKS` | `$SB/.env` y servicios | Cambia la firma/verificación de tokens; invalida access tokens existentes y puede romper MCP, REST, Realtime, Storage y Functions hasta recrear servicios. | Tratalo como rotación coordinada: `setup.py auth-keys`, verificar JWKS y volver a autorizar clientes. No mezcles claves de backups distintos. |
| `mcp-client.json` | `$BASE/mcp-client.json` | Si se pierde un cliente confidencial, no se puede recuperar el secret (solo regenerarlo). | Respaldalo cifrado; no lo imprimas ni lo copies a tickets. |
| `POSTGRES_PASSWORD` | `$SB/.env` y servicios | Requiere coordinar DB, Auth, Storage, REST, Supavisor y la app. | Tratalo como migración de mantenimiento, no como rotación casual. Probá en un host aislado. |
| Contraseña del dueño | Auth | Cambia el acceso del titular. | Usá el flujo de Auth/Admin; no edites tablas internas de Auth. |
| `ALLOWED_USER_ID` | `$BASE/app.env` | Cambia el titular autorizado. | Reemplazá, recreá app/tick y revisá la pertenencia de datos/workspaces. |
| Claves SSH / acceso al host | Host | Puede dejar fuera al instalador o abrir acceso. | Rotá por clave, revocá la anterior y revisá `authorized_keys`. |

`owner.uuid` identifica al titular y no se rota: se respalda. Si se pierde, no lo inventes; recuperalo del backup o de Auth.

## 6. SMTP

1. Editá `$SB/.env` con permisos `0600`:

   ```dotenv
   SMTP_HOST=smtp.example.com
   SMTP_PORT=587
   SMTP_USER=usuario-del-proveedor
   SMTP_PASS=clave-o-app-password
   SMTP_ADMIN_EMAIL=no-reply@example.com
   SMTP_SENDER_NAME=ContentOS
   ```

2. Recreá solo Auth:

   ```bash
   "${S[@]}" up -d --force-recreate auth
   "${S[@]}" logs --tail=50 auth
   ```

3. Probá `POST /auth/v1/recover` con la anon key sin imprimirla ni pasarla por argv. El endpoint devuelve `200` exista o no el usuario; revisá bandeja y spam. Hay límite de frecuencia (60 s por defecto).

Usá el puerto STARTTLS del proveedor (normalmente 587). La versión de Auth de este stack no configura TLS implícito para 465, y muchos VPS bloquean el puerto 25 saliente. Configurá SPF/DKIM/DMARC en el proveedor y usá un remitente autorizado. No actives logging de cuerpos de correo en producción.

Si el correo no llega: verificá resolución DNS, credenciales, firewall de salida, límites del proveedor, remitente y logs de `auth` sin volcar secretos. Un `200` del endpoint no garantiza entrega.

## 7. Actualización y rollback

La 0.1.2 es fresh-only. **No hay ruta validada** para actualizar una instalación existente ni para cambiar el pin de Supabase.

Para una release posterior:

1. Leé `CHANGELOG.md`, `RELEASE-*.md` y el README de esa release.
2. Hacé backup completo y probá restore.
3. Verificá el tag/commit y compará `deploy/self-hosted`, `compose.yaml`, `Dockerfile` y `supabase/migrations`.
4. Aplicá solo migraciones pendientes, en orden, con `psql -X -v ON_ERROR_STOP=1`. No repitas migraciones ya aplicadas ni uses `db push` a ciegas.
5. Reconstruí la app con `"${A[@]}" up -d --build --wait`.
6. Si cambia el pin de Supabase, tratalo como una migración aparte: no es un update rutinario. Esta release no lo soporta.
7. Repetí el smoke y revisá logs.

### 7.1 Migración de vínculos N:N de guiones (0.1.2)

La migración `20261209215901_content_item_script_links.sql` crea
`public.content_item_scripts`, copia los vínculos singulares existentes,
reemplaza la RPC `replace_content_script_association` para operar sobre la tabla
puente y agrega RPCs transaccionales para crear o editar un guion con vínculo.
No borra `content_scripts.source_content_item_id`: esa columna queda como legado
de rollback y deja de ser fuente de lectura. La release 0.1.1 no la contiene:
usá la revisión 0.1.2 y aplicá solo este archivo sobre la base existente.

Hacé un backup verificado y ejecutá este preflight con `PGSERVICE`/`PGPASSFILE`
configurados. Debe **abortar** si la tabla ya existe:

```sh
psql -X -v ON_ERROR_STOP=1 <<'SQL'
do $$
begin
  if to_regclass('public.content_item_scripts') is not null then
    raise exception 'public.content_item_scripts already exists; do not re-run this migration';
  end if;
end
$$;
SQL
```

La migración se ejecuta **una sola vez**: no es idempotente. Reejecutarla volvería
a insertar vínculos borrados desde la columna legada. Pausá app, tick y clientes
MCP durante la ventana: la migración toma lock de escritura sobre
`content_scripts`/`content_items` y las escrituras viejas esperan. La app 0.1.1
sigue leyendo la columna legada mientras su RPC de asociación ya escribe la tabla
puente; por eso no alcanza con pausar solo la UI.

```sh
psql -X -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/20261209215901_content_item_script_links.sql
```

Después del DDL, recargá el schema de PostgREST y verificá:

```sql
notify pgrst, 'reload schema';
select to_regclass('public.content_item_scripts') as script_links;
select count(*) from public.content_item_scripts;
```

El conteo debe coincidir con la cantidad de guiones que tenían
`source_content_item_id` no nulo. Además:

```sql
select has_table_privilege('service_role','public.content_item_scripts','select') as service_read,
       has_table_privilege('anon','public.content_item_scripts','select') as anon_read;
```

Esperá `service_read=true` y `anon_read=false`. La ventana sin escrituras es
**obligatoria**: si una escritura vieja se cuela, restaurá el backup y repetí la
ventana; no reconcilies a mano. Inmediatamente después de la migración y **antes
de reanudar escrituras**, ejecutá este chequeo. Si falla, abortá, restaurá el
backup y repetí la ventana:

```sql
do $$
begin
  if exists (
    select 1
    from public.content_scripts as script
    where script.source_content_item_id is not null
      and not exists (
        select 1
        from public.content_item_scripts as link
        where link.content_item_id = script.source_content_item_id
          and link.script_id = script.id
      )
  ) or exists (
    select 1
    from public.content_item_scripts as link
    join public.content_scripts as script on script.id = link.script_id
    where script.source_content_item_id is distinct from link.content_item_id
  ) then
    raise exception 'script link mismatch after migration; restore backup and repeat the maintenance window';
  end if;
end
$$;
```

Es un chequeo pre-cutover. Después de que la app nueva empiece a escribir, un
vínculo solo-puente es válido y la dirección "puente sin legacy" deja de aplicar.
Recién entonces reconstruí la app, ejecutá el smoke y reanudá tick y MCP.

**Rollback.** No es completo y no borra la tabla puente. Con app y MCP pausados,
restaurá la definición anterior de la RPC y sincronizá la columna legada desde la
tabla puente:

```sh
psql -X -v ON_ERROR_STOP=1 --single-transaction \
  -f supabase/migrations/20260904220000_replace_content_script_association.sql
```

```sql
update public.content_scripts as script
set source_content_item_id = (
  select link.content_item_id
  from public.content_item_scripts as link
  where link.script_id = script.id
  order by link.created_at asc, link.content_item_id asc
  limit 1
);
notify pgrst, 'reload schema';
```

Un guion con varios vínculos queda representado por uno solo, elegido de forma
determinista; la app 0.1.1 no muestra los adicionales. Conservá la tabla puente y
los datos antes de decidir un rollback de app.

Rollback:

- La app puede volver a la imagen/revisión anterior si no hubo migraciones incompatibles.
- Las migraciones de base son forward-only: no hay rollback automático. Si una migración rompe, restaurá el backup en un host aislado y planificá la vuelta.
- No borres imágenes, volúmenes ni backups anteriores hasta validar la nueva versión.

## 8. Incidentes

### Host comprometido o secreto expuesto

1. Aislá el host del tráfico público y revocá accesos SSH/API.
2. No sigas usando secretos del host: rotá JWT, service role, OAuth, SMTP, cron y `CONNECTION_ENCRYPTION_SECRET` según el alcance.
3. Revisá logs y procesos sin borrar evidencia.
4. Reconstruí desde una imagen y backups verificados si no podés confiar en el host.
5. Documentá el incidente, el alcance y las credenciales rotadas.

### Pérdida de datos o Storage

- Detené escrituras y no reinicies a ciegas.
- Identificá si falta DB, Storage o ambos. No mezcles cortes temporales.
- Restaurá en un host aislado primero. No sobrescribas producción con un backup no verificado.

### Certificado/TLS

- Revisá DNS, puertos 80/443, logs de Caddy y volumen `caddy_data`.
- No borres los volúmenes de Caddy como primer intento.
- Si hay rate limit de ACME, esperá y usá el entorno de staging solo en una instancia de prueba.

### Disco lleno o DB caída

- Liberá espacio solo después de identificar qué crece (imágenes, logs, PGDATA, Storage, backups).
- No borres `volumes/db/data`, `volumes/storage` ni `supabase_db-config`.
- Si Postgres no arranca, preservá el estado y restaurá en un host aislado.

### SMTP

- Revisá credenciales, puerto, firewall de salida y proveedor.
- No desactives TLS ni la autenticación para "probar".
- Un fallo de correo no bloquea el login del titular ya creado, pero sí la recuperación.

### MCP

- En 0.1.1 el MCP está implementado pero **no probado E2E en un VPS**. El runbook es [deploy/self-hosted/MCP.md](../deploy/self-hosted/MCP.md).
- Si `/mcp` devuelve 401, revisá `MCP_SERVER_URL`/`aud`, el hook `custom_access_token_hook`, `public.mcp_settings`, el JWKS y la allowlist antes de tocar Caddy.
- No abras `/auth/v1/admin/*` ni el registro dinámico como workaround. Los clientes se registran con `setup.py mcp-client` por la red interna.
- Si el problema es de claves/JWKS, restaurá `$SB/.env` y `supabase_db-config` del mismo corte o regenerá con `setup.py auth-keys` y volvé a autorizar.

## 9. Anexo: comandos de lectura

```bash
"${A[@]}" ps
"${S[@]}" ps
"${A[@]}" logs --tail=100 app proxy tick
"${S[@]}" logs --tail=100 auth storage db
"${S[@]}" exec -T db psql -X -U postgres -d postgres -c 'select now(), version();'
ss -lntup
df -h
```

Nunca uses `docker compose down -v`, `docker volume rm`, `docker system prune --volumes` ni `rm -rf` sobre `$BASE`, `$SB/volumes` o backups en producción. Esos comandos destruyen datos y no forman parte de este runbook.
