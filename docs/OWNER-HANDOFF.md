# Entrega y aceptación — ContentOS 0.1.0

Este documento separa lo que decide y entrega el **dueño** de lo que ejecuta el
**instalador**. Sirve como contrato de alcance para una instalación nueva en
Vercel + Supabase Cloud. No contiene credenciales ni datos personales.

Versión: **0.1.0** · Fecha de referencia: **2026-12-09** · Rama:
`contentos-vercel` · Guía técnica: [deploy/vercel/README.md](../deploy/vercel/README.md).

## 1. Partes

| Rol | Quién | Responsabilidad |
| --- | --- | --- |
| Dueño/a | Titular de la operación y de las cuentas sociales. | Decide proveedores, cuentas, dominio, plan y aceptación. Entrega accesos por canal seguro. |
| Instalador/a | Persona que ejecuta la infraestructura. | Prepara Supabase, Vercel, variables, dominio, callbacks, backups y smoke test. |
| Proveedores | Vercel, Supabase, Meta/Instagram, TikTok, Google, Cloudflare. | Disponibilidad, cuotas, revisiones y cambios de API fuera del control de la entrega. |

Una misma persona puede cumplir ambos roles, pero las decisiones y la aceptación
deben quedar registradas.

## 2. Decisiones que debe tomar el dueño

Antes de que el instalador ejecute cambios, el dueño define:

1. **Titularidad de la instalación.** Qué persona será el único usuario
   autorizado y con qué email inicia sesión.
2. **Proyecto Supabase.** Cuenta, organización, región y plan. Debe ser un
   proyecto **nuevo y vacío** de Supabase Cloud, no self-hosted.
3. **Proyecto Vercel.** Cuenta, equipo, plan (Hobby solo si el uso es personal/no
   comercial) y quién administra el proyecto.
4. **Dominio canónico.** Un solo origen HTTPS, por ejemplo
   `https://app.example.com`, y quién controla el DNS.
5. **Cuentas sociales.** Qué Instagram profesional, TikTok y/o canal de YouTube
   se conectan. No se conectan cuentas personales del instalador.
6. **Apps de proveedores.** Quién crea y administra las apps de Meta, TikTok y
   Google, y quién aprueba los permisos y la App Review.
7. **Search Console.** Si se verifica el dominio y quién administra la propiedad.
8. **Scheduler.** Si se habilita el Cloudflare Worker o se opera sin tick
   automático.
9. **Backups.** Plan de backup, retención, responsable y dónde se guardan las
   copias.
10. **Aceptación.** Quién firma y con qué evidencia.

## 3. Entregables del dueño

El dueño entrega al instalador, por un canal seguro:

- Autorización para usar el repositorio y la rama `contentos-vercel`.
- Acceso o invitación al proyecto Supabase Cloud, con rol suficiente para
  administrar Auth, Storage y la base.
- Acceso o invitación al proyecto Vercel.
- Acceso al DNS del dominio o los registros necesarios.
- Email y contraseña inicial del titular de Auth, o autorización para que el
  instalador cree el usuario y el dueño cambie la contraseña en el primer login.
- App ID/Client ID y secretos de las apps de proveedores **solo cuando** se
  habiliten OAuth. Los secretos se cargan directo en el gestor de secretos o en
  Vercel; no se pegan en tickets.
- Confirmación de qué cuentas sociales se conectan y quién acepta las
  invitaciones de tester.
- Aprobación escrita del alcance y de los límites de la sección 6.

El dueño **no** entrega contraseñas de su cuenta personal, tokens de sesión,
códigos 2FA ni capturas con secretos. Usa un gestor de contraseñas o una
invitación de rol.

## 4. Entregables del instalador

El instalador se compromete a:

1. Crear o preparar el proyecto Supabase Cloud nuevo y aplicar el bootstrap
   fresco con `psql` desde un checkout LF.
2. Verificar tablas, buckets privados, grants y advisors de seguridad.
3. Crear el titular de Auth, copiar su UUID y desactivar el registro público.
4. Crear el proyecto Vercel, fijar la rama `contentos-vercel`, Node.js 24 y
   pnpm 11.2.2.
5. Cargar las variables de Production sin exponer secretos y desplegar.
6. Configurar dominio, DNS, TLS, Site URL y redirect exacto de Auth.
7. Configurar los callbacks OAuth que el dueño habilite y documentar los que
   queden pendientes.
8. Configurar el scheduler opcional con un único destino y un secreto propio.
9. Ejecutar el smoke test de [deploy/vercel/README.md](../deploy/vercel/README.md#12-smoke-test-posterior-al-deploy)
   y registrar evidencia sin secretos.
10. Configurar o verificar un backup inicial y probar un restore aislado cuando
    el plan lo permita.
11. Entregar un inventario de variables (nombres, no valores), accesos,
    pendientes y próximos pasos.
12. Indicar qué pruebas no se pudieron ejecutar; no declarar como pasado un
    control no ejecutado.

## 5. Criterios de aceptación

La entrega se acepta cuando se cumple todo lo aplicable:

### Técnico

- [ ] La rama desplegada es `contentos-vercel` y el commit coincide con la
      release registrada en [RELEASE-0.1.0.md](../RELEASE-0.1.0.md).
- [ ] El bootstrap terminó en una transacción y la guarda `FRESH ONLY` no se
      forzó sobre una base con datos.
- [ ] `workspaces`, `content_items` y `dashboard_sync_schedule` existen.
- [ ] `publication-videos`, `script-assets` y `workspace-logos` son privados.
- [ ] `service_role` puede leer lo necesario y `anon` no puede leer
      `content_items`.
- [ ] El registro público de Auth está desactivado y el titular puede iniciar y
      cerrar sesión.
- [ ] Las rutas privadas rechazan acceso sin sesión y un usuario ajeno no ve el
      workspace del titular.
- [ ] `/api/sync/cron` devuelve 401 sin bearer y con bearer incorrecto.
- [ ] Si hay scheduler: una ejecución elegible produce un resultado real, no
      solo `skipped`, y no se duplica.
- [ ] El bucket de publicación no es accesible por URL pública.
- [ ] Existe un backup y, si el plan lo permite, se probó un restore aislado.
- [ ] Los logs no muestran secretos, tokens ni URLs firmadas.

### Del dueño

- [ ] Puede iniciar sesión con su cuenta y ve el dashboard.
- [ ] Reconoce las cuentas conectadas y los permisos solicitados.
- [ ] Entiende que TikTok Inbox no publica automáticamente y que YouTube es solo
      lectura.
- [ ] Acepta los límites de la sección 6 y el canal de soporte.
- [ ] Recibió el inventario de accesos, variables y pendientes.

## 6. Qué NO se entrega

- **Conexión de Instagram con una app nueva.** 0.1.0 solo soporta una app **existente** de Meta con Instagram Login. Las apps nuevas usan Unified Login y no son compatibles; sin app existente, Instagram no se conecta, lee ni publica.
- **No hay SLA ni soporte 24/7.** La disponibilidad depende de Vercel, Supabase,
  Cloudflare y los proveedores sociales.
- **No se migran datos** de una instalación existente. La base debe ser nueva y
  vacía.
- **MCP en VPS no está listo.** El MCP remoto es opcional y no se entrega como
  servicio validado en esta release.
- **TikTok no es Direct Post.** Se usa Upload a Inbox; el usuario termina de
  publicar desde TikTok. No se garantiza que el borrador aparezca si TikTok
  cambia la API o rechaza el video.
- **YouTube es solo lectura.** No se publican videos ni se administra el canal.
- **No se garantiza App Review.** Meta, TikTok y Google pueden rechazar permisos
  o pedir cambios. La aprobación es responsabilidad del dueño y del proveedor.
- **No se incluye asesoría legal, fiscal, de privacidad ni de cumplimiento.**
- **No se incluyen planes pagos.** Hobby/Free tienen límites y pueden pausar o
  agotar cuota.
- **No se garantiza compatibilidad con cambios futuros** de Next.js, Supabase,
  Vercel o las APIs sociales.
- **No se entrega un chatbot interno.**
- **No se promete publicación real de Reels** durante el smoke test; hacerlo
  requiere autorización explícita y una cuenta de prueba elegible.

## 7. Seguridad y privacidad

- Los secretos se cargan solo en Vercel/Cloudflare o en un gestor de secretos.
  Nunca en Git, issues, chats, capturas, logs ni en la documentación.
- `SUPABASE_SERVICE_ROLE_KEY` y `CONNECTION_ENCRYPTION_SECRET` son solo de
  servidor. No uses el prefijo `NEXT_PUBLIC_` para secretos.
- El registro público de Supabase Auth queda cerrado. La allowlist legacy no
  sustituye ese cierre.
- El dueño debe poder revocar el acceso del instalador al terminar la entrega.
- Los backups se cifran y se guardan en un lugar con acceso restringido.
- Si se sospecha una exposición, se rota el secreto, se redespliega y se revisan
  logs. El procedimiento está en [OPERATIONS.md](OPERATIONS.md).
- No se publican datos personales de terceros en la documentación de la release.

## 8. Traspaso y cierre

Al finalizar, el instalador entrega:

1. URL canónica y estado del deployment.
2. Inventario de variables (solo nombres y alcance).
3. Titular de Auth y método de recuperación.
4. Cuentas sociales conectadas y pendientes.
5. Scheduler: habilitado o no, y quién lo administra.
6. Backup inicial y responsable.
7. Lista de comprobaciones pasadas, pendientes y bloqueadas.
8. Contacto de soporte y ventana de respuesta acordada.

## 9. Firma de aceptación

Al firmar, el dueño declara que recibió la instalación, que entiende los límites
de la sección 6 y que acepta la evidencia técnica registrada.

```text
Release: ContentOS 0.1.0
Rama: contentos-vercel
Commit: COMMIT
Fecha de instalación: ____ / ____ / ________

Dueño/a
Nombre: ______________________________
Rol: _________________________________
Firma: _______________________________

Instalador/a
Nombre: ______________________________
Rol: _________________________________
Firma: _______________________________

Observaciones:
______________________________________
______________________________________
```

Este documento no reemplaza la aceptación técnica del
[RELEASE-0.1.0.md](../RELEASE-0.1.0.md) ni los procedimientos de
[OPERATIONS.md](OPERATIONS.md).
