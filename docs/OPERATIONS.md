# Operación, backups y recuperación — ContentOS 0.1.0

Procedimientos para una instalación en **Vercel + Supabase Cloud**. No contiene
secretos ni datos personales. Los valores entre `<...>` son marcadores.

Documentos relacionados: [README](../README.md),
[deploy/vercel/README.md](../deploy/vercel/README.md),
[OWNER-HANDOFF.md](OWNER-HANDOFF.md), [PROVIDER-SETUP.md](PROVIDER-SETUP.md).

## 1. Inventario de la instalación

Completá y guardá esta ficha fuera del repositorio, en un lugar privado:

| Dato | Valor |
| --- | --- |
| Versión / commit | 0.1.0 / `COMMIT` |
| URL canónica | `https://app.example.com` |
| Proyecto Vercel | `<equipo>/<proyecto>` |
| Rama de producción | `contentos-vercel` |
| Proyecto Supabase | `<organización>/<proyecto>`, región `<región>` |
| Titular de Auth | `<UUID>` (sin email en este documento) |
| Scheduler | Cloudflare Worker `<nombre>` / deshabilitado |
| Responsable técnico | `<rol o persona>` |
| Ventana de soporte | `<días y horario>` |

No copies valores de secretos en esta ficha. Registrá **dónde** están y **quién**
puede acceder.

## 2. Modelo de responsabilidad

- **Vercel** ejecuta la app y guarda los deployments. No es un backup de la base.
- **Supabase Cloud** guarda Postgres, Auth y Storage. El plan define backups,
  retención y PITR.
- **Cloudflare Workers** ejecuta el scheduler opcional. No guarda datos de la
  app.
- **Git** es la fuente de verdad del código y de la documentación.
- **Gestor de secretos** es la fuente de verdad de las credenciales.

Una copia de la base sin las variables de entorno no permite reconstruir la
instalación. Una copia de las variables sin la base tampoco. El backup completo
incluye base, Storage, configuración y el inventario de secretos.

## 3. Backups de Supabase Cloud

### 3.1 Qué respaldar

1. **Postgres**: esquema, datos y roles administrados. El bootstrap no llena el
   historial de migraciones de Supabase; guardá también la revisión aplicada y
   el manifiesto del bootstrap.
2. **Storage**: los buckets privados `publication-videos`, `script-assets` y
   `workspace-logos`, si contienen archivos que deban conservarse.
3. **Auth**: usuarios y configuración. No exportes contraseñas; Supabase no las
   expone.
4. **Configuración**: variables de Vercel (nombres y valores en un gestor
   seguro), dominio, DNS, callbacks, scheduler y versión del Worker.

### 3.2 Cómo respaldar

- Usá la función de backups del plan de Supabase. Verificá en
  **Dashboard → Database → Backups** qué retención y PITR incluye tu plan; no
  asumas que Free tiene la misma cobertura que Pro.
- Para una copia lógica adicional, usá `pg_dump` con una conexión segura
  (`PGSERVICE`/`PGPASSFILE`, TLS `verify-full`) y guardá el archivo cifrado
  fuera del repositorio. No pegues la contraseña en la línea de comandos.
- Para Storage, descargá los objetos por la API o el Dashboard con credenciales
  de servicio y guardalos cifrados. No hagas públicos los buckets para
  "respaldarlos".
- Programá una frecuencia acorde al volumen: como mínimo, antes de cada
  actualización de app o esquema, y con una copia periódica automática si el plan
  lo permite.

### 3.3 Restore

1. Elegí un **proyecto Supabase aislado** para el ensayo, no producción.
2. Restaurá la copia y verificá tablas, conteos, buckets y policies.
3. Apuntá un entorno Vercel de prueba a ese proyecto, con variables y secretos
   propios.
4. Probá login, lectura de contenido, Storage y una ruta de escritura.
5. Documentá fecha, duración, resultado y diferencias.
6. Para producción, un restore destructivo requiere aprobación explícita del
   dueño, ventana de mantenimiento y scheduler detenido.

Nunca restaures "por si acaso" sobre la base viva. Un restore mal aplicado puede
perder datos posteriores al backup.

## 4. Backups de Vercel y del repositorio

- El código se respalda en Git. Mantené la rama `contentos-vercel` y los tags de
  release en el remoto.
- Los deployments de Vercel se retienen según el plan. No son un archivo
  permanente: no dependas de ellos como único backup.
- Las variables de entorno **no** se versionan. Guardá una copia cifrada de los
  nombres y valores en el gestor de secretos, con fecha y responsable.
- `vercel env pull` escribe secretos en un archivo local. Usalo solo en un
  equipo confiable, con el archivo fuera de Git y borralo al terminar.
- Los dominios, DNS y certificados se documentan en la ficha de instalación. TLS
  lo gestiona Vercel; si usás Cloudflare, registrá el modo SSL/TLS.

## 5. Rollback de la aplicación

1. Confirmá que el problema es de la app y no de Supabase, DNS o un proveedor.
2. Pausá el scheduler para evitar escrituras durante el diagnóstico.
3. En Vercel, usá **Instant Rollback** al deployment de producción anterior
   elegible, o promové un deployment anterior.
4. Revisá que el deployment antiguo use variables compatibles. Un rollback
   reutiliza el build y la configuración de ese deployment; no aplica
   automáticamente cambios posteriores de Settings.
5. Verificá login, dashboard, una lectura y una escritura.
6. Reactivá un solo scheduler y comprobá que no se dupliquen ejecuciones.

Limitaciones:

- Hobby solo permite volver al deployment inmediatamente anterior elegible. En
  el primer deployment puede no existir uno válido.
- El rollback de app **no revierte** el esquema de Supabase, los datos ni
  Storage.
- Si la release nueva aplicó una migración incompatible, el rollback de código
  puede fallar. En ese caso, restaure base y app de forma coordinada.
- No borres la base ni Storage para "volver atrás".

## 6. Rollback de base de datos

El esquema se aplica con migraciones hacia adelante. No hay rollback automático
de migraciones en esta release.

- **Antes de actualizar**: backup verificado y compatibilidad de la versión
  anterior revisada.
- **Si falla la actualización**: detené el scheduler y la app si es necesario;
  restaurá el backup en un proyecto aislado, validá y luego decidí si se
  promueve.
- **Si hay datos nuevos posteriores al backup**: no los descartes sin
  aprobación. Exportá lo que se pueda rescatar antes de restaurar.
- **Proyecto descartable**: recrear la base solo es aceptable si el dueño
  confirma que no hay datos que conservar.
- **Vínculos de guiones**: la migración
  `20261209215901_content_item_script_links.sql` conserva la columna legada
  `content_scripts.source_content_item_id`, pero la app nueva lee y escribe
  `public.content_item_scripts`. Aplicala con backup previo, scheduler/app/MCP
  pausados y una sola transacción:
  `psql -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/20261209215901_content_item_script_links.sql`
  con `PGSERVICE`/`PGPASSFILE` configurados; no pongas la contraseña en la URL
  ni en argumentos. Se ejecuta **una sola vez**; si `to_regclass` ya devuelve la
  tabla, abortá y no la repitas. La ventana sin escrituras es obligatoria: si una
  escritura vieja se cuela, restaurá el backup y repetí la ventana; no
  reconciliés a mano. El chequeo de mismatch exacto está en
  `deploy/vercel/README.md`.
  Después ejecutá `notify pgrst, 'reload schema';` y verificá
  `to_regclass('public.content_item_scripts')`. Para rollback, restaurá la
  definición anterior de la RPC desde
  `supabase/migrations/20260904220000_replace_content_script_association.sql`
  y sincronizá `source_content_item_id` desde la tabla puente con un vínculo
  determinista (`created_at`, `content_item_id`):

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

  Ese rollback no es completo: la app 0.1.0 solo ve un vínculo y no muestra los
  adicionales. No borres la tabla puente ni los datos.

## 7. Rotación de secretos

Rotar un secreto significa crear uno nuevo, actualizarlo en todos los consumidores,
redesplegar y revocar el anterior. No alcanza con guardar la variable.

| Secreto | Dónde se usa | Procedimiento |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel (servidor) | Crear/rotar la key en Supabase, actualizar Vercel, redeploy, verificar y revocar la anterior. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel (build y navegador) | Rotar en Supabase, actualizar Vercel, **redeploy** (se fija en build), verificar. |
| Contraseña de Postgres | Bootstrap/psql | Rotar en Supabase, actualizar el gestor de secretos y los procesos que la usen. No se guarda en Vercel salvo que un proceso la necesite. |
| `CONNECTION_ENCRYPTION_SECRET` | Vercel (servidor) | **No rotar sin plan**: cambiarlo vuelve ilegibles las credenciales OAuth cifradas. Rotar implica migrar o reconectar todas las cuentas. |
| `CRON_SECRET` | Vercel y Cloudflare Worker | Generar uno nuevo, actualizar Vercel, redeploy, actualizar el Secret del Worker, verificar y revocar el anterior. |
| `INSTAGRAM_CLIENT_SECRET`, `TIKTOK_CLIENT_SECRET`, `YOUTUBE_CLIENT_SECRET` | Vercel (servidor) | Rotar en el portal del proveedor, actualizar Vercel, redeploy y reconectar si el proveedor invalida tokens. |
| `OPENROUTER_*` | Vercel (servidor) | Rotar en OpenRouter, actualizar Vercel, redeploy. Mantener las claves por dominio separadas. |
| `UPSTASH_REDIS_REST_TOKEN` | Vercel (servidor) | Rotar en Upstash, actualizar Vercel, redeploy. Sin ambas variables se deshabilita el rate limit. |
| `LANGFUSE_SECRET_KEY` | Vercel (servidor) | Rotar en Langfuse, actualizar Vercel, redeploy. |

Después de rotar:

1. Verificá login, sync, OAuth y scheduler.
2. Revisá logs por 401/403 inesperados.
3. Confirmá que el secreto viejo ya no funciona.
4. Registrá fecha, motivo y responsable en el gestor de secretos.

Si un secreto se filtró, priorizá revocarlo antes de investigar la causa. No
pegues el valor en un ticket ni en un chat.

## 8. Logs y observabilidad

### Vercel

- **Deployments → Build Logs**: errores de instalación, build y variables
  faltantes.
- **Runtime Logs**: requests, errores 5xx, OAuth, sync y cron. La retención
  depende del plan.
- **Functions**: duración, invocaciones y errores. Fluid Compute comparte CPU y
  memoria; un sync grande puede acercarse a `maxDuration=300`.
- Buscá eventos `scheduled_dashboard_sync` y errores de cron. No registres
  headers de autorización, tokens ni URLs firmadas.

### Supabase

- **Logs → API / Auth / Postgres / Storage**: errores de policies, JWT, límites
  y conexiones.
- **Advisors**: seguridad y performance. Revisalos después de cambios de
  esquema.
- **Database → Backups**: estado y retención.

### Cloudflare Worker

- **Workers → Observability**: invocaciones, errores y duración.
- El Worker solo expone errores fijos; no imprime URL, token ni cuerpo.
- Si hay fallos repetidos, revisá `APP_ORIGIN`, `CRON_SECRET`, el estado de
  Vercel y la ventana horaria.

### Qué no loguear

- Secretos, cookies, JWTs, headers `Authorization`, cuerpos de OAuth.
- URLs firmadas de Storage o de media.
- Emails, handles o datos personales en documentación o tickets.

## 9. Scheduler

- Debe existir **un solo** scheduler para la instalación. No convivan Cloudflare
  Worker con systemd/Compose sobre el mismo destino.
- El tick es `GET /api/sync/cron` con bearer. No publica ni ejecuta sync
  completo.
- Horario por defecto: 06:00 `America/Argentina/Buenos_Aires`; ventana de 120
  minutos sin cruzar el día local. Un cambio de horario rige desde el día local
  siguiente; la pausa es inmediata.
- Si el lock está ocupado, se reintenta en un tick posterior. Después de
  reclamar la fecha, un fallo no se reintenta ese día.
- Ante un corte que impida liberar el lock, la concesión predeterminada dura 900
  segundos. Esperá su vencimiento y revisá la ejecución antes de intervenir. No
  borres claims manualmente sin revisar los efectos.
- Un scheduler caído durante toda la ventana pierde la ejecución de ese día. No
  es un SLA.

Para detenerlo: eliminá el trigger del Worker y confirmá la propagación; no
alcanza con borrar el código local. Si necesitás efecto inmediato, pausá el
horario en ContentOS. Para rotar el bearer, seguí la sección 7.

## 10. Incidentes

### 10.1 Clasificación

| Severidad | Ejemplo | Primera respuesta |
| --- | --- | --- |
| S1 | Exposición de secretos, acceso no autorizado, pérdida de datos. | Contener, revocar, preservar evidencia, avisar al dueño. |
| S2 | App caída, DB inaccesible, Storage lleno, cron roto. | Diagnóstico y mitigación; rollback si aplica. |
| S3 | Un proveedor social falla o un OAuth no conecta. | Aislar el proveedor; documentar workaround. |
| S4 | Error cosmético o consulta. | Registrar y planificar. |

### 10.2 Primeros 15 minutos

1. Registrá hora, síntoma, alcance y último cambio.
2. No borres logs ni datos.
3. Si hay sospecha de secreto expuesto, revocá primero.
4. Pausá el scheduler si el incidente puede duplicar escrituras.
5. Revisá Vercel, Supabase y el proveedor externo.
6. Comunicá al dueño con hechos, no con hipótesis.

### 10.3 Casos típicos

- **Secretos expuestos**: rotar el secreto, redeploy, revocar el anterior,
  revisar logs y accesos, documentar. Si afecta datos, evaluar notificación
  según corresponda.
- **Acceso no autorizado**: desactivar el usuario en Supabase Auth, rotar
  secretos, revisar sesiones y logs, verificar policies. No borres la base.
- **Pérdida de datos**: detener escrituras, preservar el estado, restaurar en
  aislado y recién después decidir la promoción.
- **DB llena o Storage lleno**: revisar uso, limpiar archivos huérfanos con
  aprobación, ampliar plan o archivar. No borres filas para "hacer espacio" sin
  backup.
- **Cron roto**: verificar 401, `CRON_SECRET`, `APP_ORIGIN`, propagación del
  trigger y logs. Recordá que un 200 `skipped` no prueba ejecución real.
- **Deployment roto**: leer build logs, reproducir local, corregir o rollback.
- **Dominio/TLS**: verificar DNS, estado en Vercel, certificado y modo Cloudflare.
- **OAuth**: revisar callback exacto, scopes, App Review, tester y tokens
  revocados.

## 11. Cambios de configuración

- **Variables de Vercel**: guardar no cambia el deployment actual. Hay que
  redesplegar. Las `NEXT_PUBLIC_*` se incorporan al build; un cambio exige
  rebuild.
- **Supabase Auth URLs**: aplicar el cambio y probar login/callback.
- **Scheduler**: después de cambiar `CRON_SECRET` o `APP_ORIGIN`, actualizar
  Vercel y el Worker, y redesplegar ambos.
- **Dominio**: un cambio de `APP_URL` exige actualizar Auth, OAuth callbacks,
  Worker y redeploy. No dejes dos orígenes activos.
- **Esquema**: aplicar migraciones en orden, con backup y ventana. No uses
  `supabase db push` a ciegas sobre una base con datos.
- **Código**: release por rama/tag, changelog y verificación local. No edites
  producción a mano.

## 12. Límites de los planes

Revisá los valores vigentes antes de confiar en ellos:

- **Vercel Hobby**: uso personal/no comercial; 1 millón de invocaciones, 4 CPU-h
  y 360 GB-h de memoria provisionada incluidos, entre otros límites. Los ticks
  cuentan aunque devuelvan `skipped`. Instant Rollback tiene restricciones.
- **Supabase Free**: 500 MB de base, 1 GB de Storage y límite global de archivo
  de 50 MB; puede pausar proyectos inactivos. Storage y backups dependen del
  plan.
- **Cloudflare Workers Free**: límites compartidos por cuenta (por ejemplo,
  Cron Triggers, requests/día, CPU por invocación y duración máxima). ~1.440
  ticks/día consumen cuota.

Cuando el uso se acerque a los límites, el dueño decide si actualiza el plan,
archiva datos o reduce la frecuencia. No ocultes un límite agotado con reintentos
agresivos.

## 13. Troubleshooting

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| 503 al abrir la app | `APP_URL` ausente o inválida en producción | Cargar el origen HTTPS canónico y redeploy. |
| Login redirige en loop | Site URL/redirect distinto o cookies bloqueadas | Igualar `APP_URL`, Site URL y callback; probar en ventana privada. |
| `redirect_uri_mismatch` | Callback no coincide | Copiar la URL exacta, sin wildcard ni barra extra. |
| 401 en `/api/sync/cron` | Bearer ausente/incorrecto | Verificar `CRON_SECRET` en Vercel y Worker; redesplegar. |
| 401/403 en API con sesión | Allowlist/UUID incorrecto o usuario no autorizado | Revisar `ALLOWED_USER_ID`, Auth y logs. |
| 500 con service role | Key incorrecta o proyecto Supabase equivocado | Verificar URL y key; no exponerlas. |
| Build falla por pnpm | Versión o Corepack | Node 24, pnpm 11.2.2, `ENABLE_EXPERIMENTAL_COREPACK=1`. |
| Build falla por env | Variable faltante en build | Agregar dummy solo en CI/local; secreto real en Vercel. |
| Storage 413 | Límite global o de bucket | Revisar límite global ≥50 MiB y tamaño del MP4. |
| Bucket accesible sin firma | Bucket público o policy mal aplicada | Volver a privado; revisar policies; no compartir URL. |
| TikTok no descarga media | Prefijo no verificado, redirect o Deployment Protection | Verificar URL properties y HEAD/GET Range desde fuera. |
| Invalid signature TikTok | Secret/entorno distinto o cuerpo alterado | Revisar app, secret, timestamp y cuerpo crudo; no desactivar la firma. |
| Instagram no publica | Unified Login o falta permiso de publicación | Usar Instagram Login y `instagram_business_content_publish`. |
| YouTube sin refresh token | Consentimiento previo | Revocar acceso en Google y reconectar. |
| Sync no termina | Duración >300 s o proveedor lento | Revisar logs/CPU; no prometer que un sync grande termina. |
| Datos de una cuenta no aparecen | Conexión inactiva, token vencido o sin insights | Revisar conexión, reconectar y sync manual. |
| Proyecto Supabase pausado | Inactividad o cuota Free | Restaurar/actualizar plan; verificar estado antes de reintentar. |

## 14. Rutina de mantenimiento

**Diaria (si hay operación activa)**

- Revisar errores 5xx y cron.
- Confirmar que el sync programado corrió una vez.
- Revisar alertas de cuota.

**Semanal**

- Revisar logs de Auth y Storage.
- Verificar backups automáticos.
- Revisar conexiones OAuth vencidas.

**Mensual**

- Probar un restore aislado si el plan lo permite.
- Revisar advisors de Supabase y dependencias.
- Revisar accesos de Vercel/Supabase y rotar lo que corresponda.
- Revisar uso de DB/Storage frente a límites.

**Por release**

- Backup, changelog, verificación local, deploy, smoke test y aceptación.
- Actualizar [RELEASE-0.1.0.md](../RELEASE-0.1.0.md) o el documento de la nueva
  versión con el commit real.

## 15. Contactos y escalamiento

Completar fuera del repositorio:

| Rol | Contacto | Canal | Ventana |
| --- | --- | --- | --- |
| Dueño/a | `<nombre>` | `<canal>` | `<horario>` |
| Instalador/a | `<nombre>` | `<canal>` | `<horario>` |
| Vercel | Soporte del plan | Dashboard | Según plan |
| Supabase | Soporte del plan | Dashboard | Según plan |
| Cloudflare | Soporte del plan | Dashboard | Según plan |

No incluyas tokens, contraseñas ni datos personales en los tickets de soporte.
