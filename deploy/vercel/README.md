# ContentOS 0.1.0 en Vercel + Supabase Cloud

Guía de infraestructura para instalar **una base nueva y vacía** desde la rama
`contentos-vercel`, con la app en Vercel y la base en **Supabase Cloud**. No
migra datos de una instalación existente y no usa Supabase self-hosted ni un VPS.
`vercel.json` declara un cron diario nativo; el Cloudflare Worker es una
alternativa opcional para otros horarios.

> Esta guía describe una release preparada, no una instalación ya ejecutada
> contra servicios reales. Los pasos que dependen de tu cuenta, tu dominio y tus
> apps de proveedores deben validarse en el entorno de destino.

Documentos relacionados:

- [README de la release](../../README.md)
- [Variables y configuración de proveedores](../../docs/PROVIDER-SETUP.md)
- [Entrega y aceptación](../../docs/OWNER-HANDOFF.md)
- [Operación, backups y rollback](../../docs/OPERATIONS.md)
- [Release 0.1.0](../../RELEASE-0.1.0.md)
- [Documentación técnica del proyecto](../../PROJECT.md)

## 1. Antes de empezar

- **Repositorio y rama.** Necesitás acceso a la rama `contentos-vercel` y
  autorización para usarla. Para importar un repositorio privado, Vercel exige
  que la cuenta que conecta sea propietaria del repositorio o tenga el acceso que
  Vercel documenta; ser colaborador puede no alcanzar. No cambies la visibilidad
  del repositorio para evitar ese requisito.
- **Proyecto Vercel nuevo.** No reutilices el proyecto de producción existente.
  Al importar, Vercel puede desplegar automáticamente la rama por defecto: ese
  primer deployment no es la release. No cargues secretos, datos ni tu dominio
  operativo antes de verificar rama y commit.
- **Proyecto Supabase Cloud nuevo.** Elegí una región cercana, guardá la
  contraseña de Postgres en un gestor seguro y verificá que Auth, Storage y Data
  API estén habilitados. No uses un proyecto con tablas propias en `public`.
  El bootstrap depende de los roles administrados `anon`, `authenticated` y
  `service_role`, de los esquemas `auth` y `storage` y de extensiones
  disponibles en Supabase; no es SQL genérico para un Postgres vacío.
- **Herramientas.** Git, Node.js 24, pnpm 11.2.2 (el repo declara
  `packageManager`), Python 3 y un cliente `psql` de PostgreSQL 15 o posterior.
- **Plan.** Vercel Hobby está limitado a uso personal/no comercial según sus
  términos. Supabase Free puede pausar proyectos inactivos y tiene cuotas
  acotadas. Revisá precios, cuotas y elegibilidad antes de usar la instalación
  para una empresa.

## 2. Obtener un checkout LF de la release

El bootstrap verifica por SHA-256 dos migraciones históricas. Un checkout con
finales de línea CRLF cambia los bytes y hace fallar esa verificación. En
Windows, `core.autocrlf=true` es una causa típica.

Usá un checkout aislado con LF y la misma revisión que vas a desplegar:

```sh
git -c core.autocrlf=false clone --branch contentos-vercel <URL-PRIVADA> contentos-0.1.0
cd contentos-0.1.0
git rev-parse HEAD
```

Si no podés clonar, verificá que el árbol de trabajo no tenga conversiones CRLF
antes de generar el SQL. No modifiques las migraciones ni los hashes para
"hacer pasar" el bootstrap.

## 3. Crear y preparar Supabase Cloud

1. Creá el proyecto en <https://supabase.com/dashboard>.
2. Guardá la contraseña de Postgres y la región elegida.
3. En **Authentication → Providers**, habilitá Email/Password.
4. En **Authentication → URL Configuration**, dejá la Site URL para el final:
   primero necesitás el origen HTTPS canónico.
5. Verificá en **Storage** que el límite global de archivo sea de al menos
   **50 MiB** (52 428 800 bytes), el límite del bucket privado
   `publication-videos`. Si el límite global es menor, el bucket no podrá
   recibir el MP4 aunque su propio límite sea mayor.
6. No cargues datos reales hasta completar el bootstrap y el smoke test.

## 4. Bootstrap transaccional con psql

El generador `deploy/bootstrap-fresh.py`:

- valida que la lista de migraciones coincida con el repositorio;
- aplica dos excepciones históricas **solo para una base fresca**, verificadas
  por hash;
- añade los grants de servicio de `deploy/legacy-service-grants.sql`;
- envuelve todo en una transacción y una guarda `FRESH ONLY` que aborta si
  `public` ya contiene relaciones.

No es un SQL para pegar en el editor web: necesita `psql`. No ejecutes
`supabase db push` a ciegas después.

### 4.1 Preparar una conexión segura

En **Supabase → Connect** copiá host, puerto, base y usuario correctos. Preferí
conexión directa si tu red admite IPv6; si no, elegí **Session pooler**, no
transaction pooler. Usá TLS con verificación de certificado y hostname:
`sslmode=verify-full` y el `sslrootcert` correspondiente.

Configurá `PGSERVICE` y `PGPASSFILE` con un service file y un password file de
libpq. En Unix, protegelos con `chmod 600`. No pongas la contraseña en
argumentos, URLs, historial, logs ni en un archivo del repositorio.

Comprobá la identidad y la región del destino en Dashboard/Connect antes de
ejecutar. Una conexión apuntando al proyecto equivocado es un incidente.

### 4.2 Generar y aplicar el SQL

Desde la raíz del checkout LF, en un shell POSIX:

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

Si falla con `changed: review fresh-only exception`, **no edites las
migraciones ni los checksums**: obtené otro checkout LF y revisá la revisión.
Si falla por una tabla existente, la guarda `FRESH ONLY` funcionó: no fuerces
el bootstrap sobre una base con datos.

Guardá fuera del repositorio la revisión aplicada y el manifiesto de archivos.
El bootstrap no llena el historial de migraciones de Supabase.

### 4.3 Verificar el esquema

Con una conexión de administrador, sin imprimir secretos:

```sql
select to_regclass('public.workspaces') as workspaces,
       to_regclass('public.dashboard_sync_schedule') as schedule,
       to_regclass('public.content_items') as content_items;

select id, public, file_size_limit from storage.buckets
 where id in ('publication-videos', 'script-assets', 'workspace-logos');

select has_table_privilege('service_role','public.content_items','select') as service_read,
       has_table_privilege('anon','public.content_items','select') as anon_read;
```

Esperá las tablas presentes, `service_read=true`, `anon_read=false` y los tres
buckets privados. Revisá también las policies de workspace, Storage y los
advisors de seguridad de Supabase. El SQL de inspección no sustituye las pruebas
de acceso del punto 12.

Verificá además la tabla puente de guiones:

```sql
select to_regclass('public.content_item_scripts') as script_links,
       has_table_privilege('service_role','public.content_item_scripts','select') as service_read,
       has_table_privilege('anon','public.content_item_scripts','select') as anon_read;

select count(*) as backfilled_links from public.content_item_scripts;
```

Esperá `script_links` presente, `service_read=true`, `anon_read=false` y un
conteo igual a la cantidad de guiones que tenían `source_content_item_id` no nulo.

### 4.4 Actualizar una base existente a los vínculos múltiples

La migración `20261209215901_content_item_script_links.sql` crea
`public.content_item_scripts`, copia los vínculos singulares existentes,
reemplaza la RPC `replace_content_script_association` para operar sobre la tabla
puente y agrega RPCs transaccionales para crear o editar un guion con vínculo.
No borra `content_scripts.source_content_item_id`; esa columna queda como legado
de rollback y deja de ser fuente de lectura. La release 0.1.0
original no contiene esta migración: usá la revisión nueva del repositorio y
aplicá solo este archivo sobre la base existente.

Hacé un backup verificado y ejecutá este preflight con `PGSERVICE`/
`PGPASSFILE` ya configurados. Debe **abortar** si la tabla ya existe:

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

La migración se ejecuta **una sola vez**: no es una operación idempotente de
producción. Reejecutarla volvería a insertar vínculos borrados desde la columna
legada. Pausá scheduler/Worker y no uses la app ni el MCP durante la ventana: la
migración toma lock de escritura sobre `content_scripts`/`content_items` y las
escrituras viejas esperan. La app 0.1.0 sigue leyendo la columna legada y su RPC
de asociación ya escribe la tabla puente; por eso no alcanza con pausar solo la
UI.

Aplicá la migración en una sola transacción:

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

Desplegá la app nueva, ejecutá el smoke test y recién entonces reanudá las
escrituras y el scheduler.

La ventana sin escrituras es **obligatoria**, no un fallback. Si alguna
escritura vieja se cuela, restaurá el backup y repetí la ventana; no intentes
reconciliar a mano. El problema no es solo `create`/`PATCH`: un `PATCH` viejo
puede desvincular o cambiar la pieza, y la RPC vieja de asociación ya escribe la
tabla puente mientras la app 0.1.0 sigue leyendo la columna legada.

Inmediatamente después de la migración y **antes de desplegar/reanudar
escrituras**, ejecutá este chequeo. Si falla, abortá, restaurá el backup y
repetí la ventana:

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

Este chequeo es pre-cutover. Después de que la app nueva empiece a escribir, un
vínculo solo-puente es válido; la dirección "puente sin legacy" deja de ser
aplicable.

**Rollback.** No es completo y no borra la tabla puente. Con la app y el MCP
pausados, restaurá la definición anterior de la RPC y sincronizá la columna
legada desde la tabla puente:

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
determinista; la app 0.1.0 no muestra los adicionales. Conservá la tabla puente
y los datos antes de decidir un rollback de app.

La paginación de la app avanza por la longitud real de cada página, no por el
`Max Rows` configurado. Un `Max Rows` menor a 1000 ya no trunca listas ni
vínculos.

## 5. Crear el usuario titular y cerrar el registro

1. En **Authentication → Users**, creá el usuario del dueño con contraseña
   segura y email confirmado según el flujo del Dashboard.
2. Copiá su UUID exacto, en minúsculas. Lo vas a usar como `ALLOWED_USER_ID`.
3. **Desactivá el registro público** en Supabase Auth, incluidos los logins
   anónimos que no necesites.
4. Dejá `ALLOWED_USER_EMAIL` vacío. Con el registro cerrado, el UUID es el
   identificador canónico y evita ampliar el acceso legacy a una segunda
   identidad.
5. No actives `CONTENTOS_ENABLE_SIGNUP=true` para una instalación privada.

En esta release, la allowlist legacy no es una prohibición global de nuevas
cuentas: el cierre en Supabase Auth es la barrera para que no se registren
usuarios. Las rutas de workspace aceptan usuarios autenticados no anónimos y
aplican aislamiento por propietario. No confundas una cosa con la otra.

## 6. Crear el proyecto en Vercel

1. Importá el repositorio y elegí **Add New Project**; no modifiques el proyecto
   de producción existente.
2. Framework: **Next.js**. Root Directory: `/`.
3. Node.js: **24**. pnpm: **11.2.2** (el repo lo declara en `packageManager`).
4. Install Command: `pnpm install --frozen-lockfile`.
5. Build Command: `pnpm build`.
6. En **Settings → Environments → Production → Branch Tracking**, seleccioná
   `contentos-vercel` y guardá.
7. Verificá en **Deployments** que la rama y el commit sean los de la release
   antes de asignar el dominio o cargar datos.
8. `vercel.json` declara `fluid: true`. Fluid Compute es el valor por defecto en
   proyectos nuevos, pero se explicita para que la configuración quede en el
   repositorio. La ruta de cron fija `maxDuration=300`, el máximo de Hobby con
   Fluid. Un trabajo de más de 300 s puede cortarse: no hay garantía de que un
   sync grande termine.

**Preview no es producción.** Las URLs de preview cambian y la app valida
`APP_URL` y el Host/Origin canónicos. No compartas base, secretos, callbacks ni
cron productivos con previews. Si necesitás probar previews, usá un proyecto
Supabase separado y un hostname HTTPS estable; si no tenés ese aislamiento,
deshabilitá previews funcionales.

## 7. Variables de entorno

Cargá las variables en **Production** antes de lanzar el deployment definitivo.
Los cambios de variables requieren un **nuevo deployment**.

| Variable | Obligatoria | Valor / alcance |
| --- | --- | --- |
| `APP_URL` | Sí | Origen HTTPS canónico, por ejemplo `https://app.example.com`, sin ruta, puerto, query ni alias de preview. |
| `NEXT_PUBLIC_SUPABASE_URL` | Sí | URL HTTPS del proyecto Supabase nuevo. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sí | Anon/publishable key pública compatible; queda en el bundle. |
| `SUPABASE_URL` | Sí | La misma URL del proyecto Supabase. |
| `SUPABASE_SERVICE_ROLE_KEY` | Sí | Service-role/secret key; solo servidor, nunca con prefijo `NEXT_PUBLIC_`. |
| `ALLOWED_USER_ID` | Sí | UUID canónico en minúsculas del titular de Auth. Requerido para publicación legacy. |
| `CONNECTION_ENCRYPTION_SECRET` | Sí | Secreto aleatorio persistente, mínimo 16 caracteres; preferí 32 bytes aleatorios. Respaldalo: cambiarlo sin migración vuelve ilegibles las credenciales cifradas. |
| `ENABLE_EXPERIMENTAL_COREPACK` | Recomendada | `1`, para respetar `packageManager: pnpm@11.2.2`. |
| `ALLOWED_USER_EMAIL` | No | Dejalo vacío en esta instalación. Usar UUID y email a la vez amplía el acceso legacy. |
| `CRON_SECRET` | Solo si usás scheduler | Secreto aleatorio largo, distinto de los demás. Solo servidor. |
| `AUTH_USERNAME`, `AUTH_PASSWORD`, `AUTH_SECRET` | No | Configuración legacy alternativa; no hacen falta para el login Supabase de esta guía. |
| `CONTENTOS_DOMAIN` | No | Es para Caddy/VPS; no se usa en Vercel. |
| `NEXT_PUBLIC_REPOSITORY_URL` | No | URL HTTPS de GitHub (`owner/repo`) para los botones de `/about`; se fija en build. Vacío o inválido los oculta. |

Opcionales según el flujo que habilites: `NEXT_PUBLIC_REPOSITORY_URL`,
`INSTAGRAM_CLIENT_ID`,
`INSTAGRAM_CLIENT_SECRET`, `INSTAGRAM_API_BASE_URL`,
`INSTAGRAM_GRAPH_API_VERSION`, `TIKTOK_CLIENT_KEY`,
`TIKTOK_CLIENT_SECRET`, `CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED`,
`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
`OPENROUTER_API_KEY_ANALYSIS`, `OPENROUTER_API_KEY_TRANSCRIPTION`,
`OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA`, `OPENROUTER_API_KEY`,
`APIFY_TOKEN`, `APIFY_INSTAGRAM_ACTOR_ID`, `UPSTASH_REDIS_REST_URL`,
`UPSTASH_REDIS_REST_TOKEN`, `LANGFUSE_*` y `OPUSCLIP_*`.

No cruces las API keys de OpenRouter entre análisis, transcripción y
competencia. No pongas secretos en variables `NEXT_PUBLIC_`. No subas
`.env.local` ni captures con tokens.

## 8. Dominio, DNS y TLS

1. En **Vercel → Project → Domains**, agregá el dominio y seguí el registro DNS
   que indique Vercel. Vercel gestiona el certificado TLS.
2. Usá un único origen canónico. No agregues `www`, IP ni aliases de preview a
   `APP_URL`.
3. Si usás Cloudflare delante de Vercel, configurá SSL/TLS **Full (strict)** y
   reglas compatibles con POST, webhooks, callbacks y descargas por Range.
4. Esperá la propagación y comprobá HTTPS antes de continuar. Un certificado
   todavía aprovisionándose puede hacer fallar OAuth y Auth.

## 9. URLs de Supabase Auth

En **Supabase → Authentication → URL Configuration**:

- **Site URL**: el mismo origen HTTPS canónico de `APP_URL`.
- **Redirect URLs**: agregá exactamente
  `https://TU-DOMINIO/auth/callback`. Sin wildcard y sin barra final distinta.
- La confirmación de registro usa
  `/auth/callback?next=%2Fworkspaces`; prepará SMTP propio si necesitás
  entrega confiable.
- Verificá que el registro público y los logins anónimos sigan desactivados.

## 10. Callbacks OAuth y Search Console

Los callbacks dependen del dominio y de las apps de cada proveedor. La guía
completa, con permisos, App Review y errores típicos, está en
[PROVIDER-SETUP.md](../../docs/PROVIDER-SETUP.md). Los valores exactos son:

- Instagram: `https://TU-DOMINIO/api/oauth/instagram/callback`
- TikTok: `https://TU-DOMINIO/api/oauth/tiktok/callback`
- YouTube: `https://TU-DOMINIO/api/oauth/youtube/callback`
- Search Console: no se carga en ContentOS; se verifica la propiedad del dominio
  o el prefijo de URL.

No uses una cuenta personal del instalador como cuenta de la app. El dueño
decide qué cuentas se conectan y autoriza las apps.

## 11. Scheduler opcional con Cloudflare Workers

`vercel.json` ya declara un cron nativo diario a las 09:00 UTC (06:00
`America/Argentina/Buenos_Aires`; requiere `CRON_SECRET` en Production). Seguí
esta sección solo si lo reemplazás por el Worker, quitando antes ese cron.

El tick hace `GET /api/sync/cron`; no publica contenido ni ejecuta un sync
completo. La base decide la hora y la zona: por defecto 06:00
`America/Argentina/Buenos_Aires`, con una ventana de 120 minutos que no cruza el
día local. Si el lock está ocupado, se reintenta en un tick posterior; después
de reclamar la fecha, un fallo no se reintenta ese día.

Vercel Hobby solo permite cron diario con precisión horaria, insuficiente para
horarios y zonas arbitrarias. Por eso se usa un Worker externo opcional:

1. Generá un `CRON_SECRET` aleatorio fuerte y cargalo en Vercel Production;
   redesplegá.
2. En Cloudflare Workers & Pages creá un Worker propio desde el Dashboard y pegá
   el contenido íntegro de [tick-worker.mjs](tick-worker.mjs). No necesita ruta
   pública ni handler HTTP.
3. En **Settings → Variables and Secrets**, agregá `APP_ORIGIN` como texto con
   el mismo origen HTTPS canónico y `CRON_SECRET` como **Secret** con el mismo
   valor de Vercel. Desplegá los cambios. No pegues el secreto en código,
   repositorio, historial ni archivo compartido.
4. En **Settings → Triggers**, agregá `* * * * *` (cada minuto). La propagación
   puede tardar hasta 15 minutos.
5. Activá observabilidad del Worker y revisá invocaciones, errores y los logs de
   `scheduled_dashboard_sync` en Vercel. No habilites captura de headers ni
   cuerpos sensibles.
6. Verificá el negativo y el positivo del punto 12. Un 200 con `skipped` prueba
   autenticación, no ejecución real.

El Worker espera hasta 310 s, rechaza redirecciones y cualquier status que no sea
2xx, cancela el cuerpo y solo expone errores fijos sin URL ni token. El código
tiene una prueba local sin red:

```sh
node --test deploy/vercel/tick-worker.check.mjs
```

No registres otro cron para el mismo destino. Si convivís con el tick de Compose
o systemd, dejá uno solo. Workers Free tiene límites compartidos y ~1.440 ticks
por día consumen cuota; un scheduler caído durante toda la ventana pierde la
ejecución de ese día. No es un SLA.

## 12. Smoke test posterior al deploy

- [ ] `GET https://TU-DOMINIO/api/sync/cron` sin header devuelve 401. Con un
      bearer **incorrecto de prueba** también devuelve 401. No uses `curl -L`.
- [ ] Para el positivo, usá un archivo curl privado `0600` fuera del repositorio
      con `url` y `header = "Authorization: Bearer ..."`, y ejecutá
      `curl --config /ruta/privada --silent --show-error --max-time 310`.
      Esperá JSON `skipped` o `completed`; 3xx/5xx no es éxito. Esto puede
      tener efectos si está en ventana.
- [ ] Login del titular, logout y rechazo de rutas privadas sin sesión. Un
      usuario distinto no debe acceder al legacy. Auth no debe permitir registro
      público ni usuarios anónimos.
- [ ] Crear, editar, leer y eliminar un guion de prueba. En un entorno aislado,
      crear dos usuarios/workspaces y comprobar que cada uno ve solo el suyo.
      Sin sesión, ni REST anónimo ni Storage privado deben exponer datos.
      Eliminá los fixtures.
- [ ] Subir y leer un MP4 pequeño desde la UI. `publication-videos` debe ser
      privado y no accesible por URL no firmada. No publiques un Reel real
      durante el smoke test.
- [ ] Con una conexión social válida, habilitar el horario, esperar al siguiente
      día local y comprobar una única ejecución real en Dashboard/DB y logs. La
      tabla `dashboard_sync_claims` registra la fecha reclamada, no prueba el
      éxito por sí sola. Si no hay cuenta o cron real, dejá este punto
      **pendiente**, no lo marques como pasado.
- [ ] Verificar el callback de Auth con el dominio final y, si corresponde, los
      callbacks OAuth exactos de cada app.
- [ ] Confirmar que existe un backup y que se probó un restore aislado.

## 13. Backups y rollback

Antes de actualizar, respaldá datos, configuración y credenciales en un gestor
seguro. En Vercel, **Instant Rollback** de Hobby solo permite volver al
deployment de producción inmediatamente anterior elegible; reutiliza el build y
la configuración de ese deployment, y no revierte Supabase ni Storage. Un
rollback de app no revierte el esquema.

Deshabilitá el tick durante un rescate y reactivá uno solo después de verificar.
Para el procedimiento completo, la rotación de secretos y los incidentes, leé
[OPERATIONS.md](../../docs/OPERATIONS.md). Para la aceptación formal, leé
[OWNER-HANDOFF.md](../../docs/OWNER-HANDOFF.md).

## 14. Límites y notas de la release

- Supabase Free documenta 500 MB de base, 1 GB de Storage y un límite global de
  archivo de 50 MB; la app limita el MP4 a 50 MiB y el límite más restrictivo
  prevalece. Free puede pausar proyectos inactivos.
- Vercel Hobby documenta 1 millón de invocaciones, 4 CPU-h y 360 GB-h de memoria
  provisionada incluidos; los ticks cuentan incluso si devuelven `skipped`.
- Cloudflare Workers Free tiene límites compartidos; el Worker no es un SLA.
- TikTok Inbox **no es Direct Post**: el usuario termina de publicar en TikTok.
- YouTube es solo lectura; no se publican videos.
- La app no incluye un chatbot interno. El MCP remoto es opcional y no se
  entrega como servicio validado en esta release.
- Los proveedores pueden cambiar permisos, cuotas o requisitos de revisión. Una
  variable configurada no certifica que la app esté aprobada.
