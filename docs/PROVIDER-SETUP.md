# Configuración de Instagram, TikTok, YouTube y Google Search Console

Esta guía es para la persona que instala ContentOS y para el dueño de la cuenta.
No contiene credenciales reales: todo lo que está en MAYÚSCULAS o entre <...>
es un marcador que hay que reemplazar.

En la rama VPS, ContentOS usa el Supabase self-hosted del mismo servidor (ver
[README de release](../README.md) y [self-hosted](../deploy/self-hosted/README.md)).
No hace falta crear un proyecto en Supabase Cloud. Las variables de proveedores
van en `$BASE/app.env`; las de Supabase, en `$SB/.env`.

## 0. Roles y regla de oro

Separá dos responsabilidades:

- **Instalador:** infraestructura, migraciones, variables, dominio, backups y
  smoke test técnico.
- **Dueño:** decide qué cuentas se conectan, aprueba las apps, entrega accesos
  por un canal seguro y valida los datos y permisos.

El dueño no comparte contraseñas por chat, correo ni capturas. Usá un gestor de
contraseñas o una invitación de rol. El instalador nunca pega secretos en el
repositorio, issues, mensajes o capturas.

Antes de empezar, anotá en un lugar privado:

- Dominio canónico de la app, por ejemplo https://app.example.com.
- Correo del dueño que inicia sesión.
- Proveedor de DNS y quién lo administra.
- Cuentas a conectar: Instagram profesional, TikTok y/o canal de YouTube.
- Quién mantiene la instalación después de la entrega.

Secretos que van **solo al servidor**: SUPABASE_SERVICE_ROLE_KEY,
CONNECTION_ENCRYPTION_SECRET, CRON_SECRET, INSTAGRAM_CLIENT_SECRET,
TIKTOK_CLIENT_SECRET, YOUTUBE_CLIENT_SECRET. Nunca uses NEXT_PUBLIC_ para un
secreto. No desactives la validación de firmas de TikTok ni la verificación de
origen para "hacer que funcione". Guardá una copia de
CONNECTION_ENCRYPTION_SECRET: si se pierde, las credenciales cifradas quedan
ilegibles. En Vercel, cambiar una variable exige un deployment nuevo; en VPS,
recrear el contenedor de la app.

## 1. Instagram y Meta

ContentOS usa **Instagram API with Instagram Login**, no Facebook Login
clásico ni una app exclusiva de Unified Login. Pide:

- instagram_business_basic
- instagram_business_manage_insights
- instagram_business_content_publish **solo si se publican Reels**

No pidas mensajes, comentarios ni publicidad que la app no use.

### 1.1 Cuenta

1. La cuenta debe ser profesional (Business o Creator).
2. El dueño debe poder iniciar sesión y aceptar la invitación de tester o el
   consentimiento de la app.
3. Si está vinculada a una página de Facebook, el dueño necesita rol suficiente.

### 1.2 Requisito crítico: app existente

> **Meta ya no permite configurar Instagram Login en apps nuevas.** Las apps
> nuevas solo ofrecen Unified Login, y el adaptador de 0.1.1 implementa
> Instagram Login. Por eso esta release solo puede conectar Instagram si el
> dueño **ya tiene una app existente** con **API setup with Instagram login**.
> Si no la tiene, Instagram no se puede conectar, leer ni publicar en 0.1.1.
> No intentes crear una app nueva para forzarlo.

Si ya tenés esa app existente:

1. Entrá a https://developers.facebook.com/apps/ con la cuenta del dueño o un
   administrador autorizado.
2. Abrí la app existente. No crees una nueva para esta release.
3. Verificá que tenga el producto **Instagram** con **API setup with Instagram
   login**. Si solo ofrece Unified Login, no sirve para el adaptador actual.
4. En App settings > Basic anotá App ID y App Secret. El secret va solo al
   servidor.
5. Completá política de privacidad, términos y contacto. Meta puede exigir
   verificación de negocio y política de eliminación de datos.
6. En App Domains agregá el dominio. Si Meta pide verificación, seguí el
   método del panel (meta-tag o DNS); no inventes archivos.

### 1.3 Redirect URI

Agregá exactamente:

    https://APP_URL/api/oauth/instagram/callback

Sin wildcard, sin barra final distinta y sin www si el dominio canónico no lo
usa. Para https://app.example.com es
https://app.example.com/api/oauth/instagram/callback.

### 1.4 Desarrollo, App Review y Live

- En desarrollo solo acceden personas con rol en la app. Agregá al dueño como
  Instagram Tester y aceptá la invitación desde Instagram.
- Para clientes externos hace falta App Review y Advanced Access a los permisos
  usados. Meta pide explicar el caso de uso y subir una grabación por permiso.
- Después de aprobar, poné la app en Live.
- Si cambian la contraseña, revocan la sesión o hay una revisión de seguridad,
  el token se invalida. Solución: reconectar desde ContentOS.

### 1.5 Variables

    INSTAGRAM_CLIENT_ID=...
    INSTAGRAM_CLIENT_SECRET=...
    INSTAGRAM_API_BASE_URL=https://graph.instagram.com
    INSTAGRAM_GRAPH_API_VERSION=v25.0

No cargues INSTAGRAM_ACCESS_TOKEN ni INSTAGRAM_USER_ID si usás OAuth.

### 1.6 Errores típicos

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| Invalid OAuth redirect URI | La URI no coincide | Comparar carácter por carácter |
| Invalid scope | Falta permiso o aprobación | Revisar App Review y reautorizar |
| Session has been invalidated | Contraseña/sesión revocada | Reconectar Instagram |
| Cannot parse access token | Token vacío, truncado o de otra app | Reconectar; no editar a mano |
| No conecta, lee ni publica | App nueva con Unified Login o falta instagram_business_content_publish | Usar una app existente con Instagram Login; 0.1.1 no soporta Unified Login |

## 2. TikTok for Developers

ContentOS usa Login Kit y Content Posting API (Upload a Inbox). El envío es un
**borrador**: el usuario termina de publicar desde TikTok. No es Direct Post.
Por eso se usa video.upload, no video.publish.

Permisos:

- user.info.basic
- user.info.profile
- user.info.stats
- video.list
- video.upload **solo si se habilita el envío a Inbox**

Si no usás envío, no solicites video.upload ni video.publish. Si ves
video.publish seleccionado, quitarlo antes de la revisión: esta versión no lo
implementa y TikTok exige demostrar todos los permisos.

### 2.1 Crear la app

1. Entrá a https://developers.tiktok.com/ y creá una cuenta de desarrollador.
2. Creá la app con nombre, descripción, ícono, privacidad y términos.
3. Agregá Login Kit, Display API y Content Posting API si usás envío.
4. Anotá Client key y Client secret. El secret va solo al servidor.

### 2.2 URLs

Login Kit:

    https://APP_URL/api/oauth/tiktok/callback

Webhooks:

    https://APP_URL/api/webhooks/tiktok

En URL properties, verificá el dominio o el prefijo. Para PULL_FROM_URL,
verificá el prefijo que contiene:

    https://APP_URL/api/publish-media/

TikTok descarga el MP4 desde esa URL. Debe responder sin redirecciones, con
HEAD/GET y Range, y la protección de deployment no debe bloquearla. No hagas
público el bucket: la URL firmada es temporal.

### 2.3 Sandbox y Production

- La primera revisión se demuestra en Sandbox. Sandbox y Production tienen
  credenciales y configuración separadas.
- Al pasar a producción, reemplazá TIKTOK_CLIENT_KEY y TIKTOK_CLIENT_SECRET por
  los de Production y redesplegá.
- El webhook de prueba debe devolver HTTP 200. Un 401 Invalid signature
  significa que la firma no coincide: revisá TikTok-Signature, el cuerpo crudo,
  el timestamp y que el secret sea de la misma app y entorno. No desactives la
  validación.
- Si cambiás el secret en el portal, actualizalo en el entorno y redesplegá.
  En Vercel, guardar la variable no alcanza.

### 2.4 App Review y video

TikTok acepta hasta 5 videos de 50 MB. Mostrá el flujo completo, con la UI real
y el dominio de la app:

1. Abrir ContentOS y entrar a Conectar TikTok.
2. Iniciar sesión y autorizar permisos.
3. Volver y mostrar la cuenta conectada.
4. Mostrar perfil, estadísticas y videos.
5. Si pediste video.upload, mostrar el envío a Inbox y el borrador en TikTok.
6. Si pediste video.publish, mostrar publicación directa; si no la
   implementaste, no la pidas.
7. Cerrar mostrando el dominio visible.

Motivos de rechazo: pedir permisos que no se demuestran, mostrar un dominio
distinto, no mostrar la UI, video cortado o con secretos, o usar Production
cuando la primera revisión exige Sandbox.

### 2.5 Variables

    TIKTOK_CLIENT_KEY=...
    TIKTOK_CLIENT_SECRET=...
    # Solo después de verificar el prefijo de media:
    # CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED=true

### 2.6 Errores típicos

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| 401 Invalid signature en Test URL | Secret de otra app/entorno, header ausente o timestamp inválido | Verificar firma, cuerpo crudo y secret; redesplegar |
| scope_not_authorized | Falta video.upload o no se concedió | Reautorizar y revisar scopes |
| url_ownership_unverified | Prefijo de media no verificado | Verificar URL properties |
| access_token_invalid | Token vencido o revocado | Reconectar TikTok |
| El video no llega | Deployment Protection o redirect | Probar HEAD/GET Range desde fuera |

## 3. YouTube y Google Cloud

ContentOS pide solo lectura:

- https://www.googleapis.com/auth/youtube.readonly
- https://www.googleapis.com/auth/yt-analytics.readonly

No pide publicar videos. El dueño necesita un canal de YouTube asociado a la
cuenta de Google que autoriza.

### 3.1 Proyecto y APIs

1. Entrá a https://console.cloud.google.com/ y creá un proyecto nuevo.
2. Habilitá YouTube Data API v3 y YouTube Analytics API.
3. No mezcles este proyecto con otras apps del dueño.

### 3.2 Consentimiento

1. Configurá OAuth consent screen como External.
2. Completá nombre, correo de soporte, dominio autorizado, privacidad y
   términos.
3. Agregá los dos scopes de solo lectura.
4. En Testing, agregá al dueño como Test user.
5. Publicá en Production cuando esté listo. Google puede pedir verificación
   porque los scopes son sensibles; prepará justificación y video si lo pide.
6. Si el dueño no es tester y la app sigue en Testing, el flujo falla.

### 3.3 Cliente OAuth

1. Creá un OAuth client ID de tipo Web application.
2. Redirect URI exacta:

    https://APP_URL/api/oauth/youtube/callback

3. Anotá Client ID y Client Secret. El secret va solo al servidor.
4. El flujo pide access_type=offline y prompt=select_account consent. Si no
   aparece refresh token, revocá el acceso de la app en Google y reconectá.

### 3.4 Variables

    YOUTUBE_CLIENT_ID=...
    YOUTUBE_CLIENT_SECRET=...

### 3.5 Errores típicos

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| redirect_uri_mismatch | URI distinta | Copiar la exacta |
| access_denied | Canceló o no es tester | Reautorizar; agregar tester |
| No devolvió refresh token | Consentimiento previo | Revocar acceso y reconectar |
| No devolvió un único canal | Sin canal o varios | Usar una cuenta con un canal |
| App en Testing | Falta publicar/verificar | Publicar en Production |

## 4. Google Search Console

Search Console no es OAuth de YouTube y no hace falta para leer YouTube. Sirve
para verificar la propiedad del dominio y monitorear Google Search.

### 4.1 Dominio (recomendado)

1. Entrá a https://search.google.com/search-console/ con la cuenta del dueño.
2. Agregá una propiedad Domain con el dominio raíz, sin https://.
3. Elegí DNS TXT. Search Console da un valor google-site-verification=...
4. Creá un registro TXT en el nombre raíz (@) con ese valor.
5. Esperá propagación y pulsá Verify. Si falla, consultá el TXT y no cambies el
   valor.
6. Verificar el dominio raíz cubre sus subdominios.

### 4.2 Prefijo de URL

1. Agregá una propiedad URL prefix, por ejemplo https://app.example.com/.
2. Elegí HTML file y descargá el archivo.
3. Publicalo en la raíz, en la ruta exacta, sin cambiar nombre ni contenido.
   No debe requerir login.
4. Abrilo en incógnito y pulsá Verify.

### 4.3 Después

- No hay que cargar nada en ContentOS.
- Si hay sitemap, agregalo; si no, no inventes uno.
- Si borrás el DNS o el archivo, perdés la verificación.

## 5. Dominio, DNS y HTTPS

### Vercel

- Un solo origen canónico. No agregues www ni alias de preview a APP_URL.
- En Vercel > Project > Domains agregá el dominio y seguí el DNS indicado.
  Vercel gestiona TLS.
- Si usás Cloudflare, SSL/TLS Full (strict) y reglas compatibles con POST,
  webhooks y callbacks.
- En Supabase Auth > URL Configuration, Site URL debe ser el mismo origen y la
  redirect URL debe incluir https://APP_URL/auth/callback.

### VPS

- Necesitás dos nombres: app y API de Supabase, por ejemplo app.example.com y
  api.example.com.
- Ambos deben resolver al VPS desde Internet y desde los contenedores
  (hairpin/NAT). Abrí TCP 80/443 y UDP 443 si usás HTTP/3.
- Caddy obtiene TLS. No publiques 3000, Studio, base ni pooler.
- Con Cloudflare, Full (strict) y reglas compatibles con webhooks y Range.

## 6. Matriz de verificación

- [ ] Instagram: conectar; ver perfil, estadísticas y videos.
- [ ] Instagram: si se pidió publicación, autorizar el permiso; no publicar un
      Reel real sin autorización.
- [ ] TikTok: conectar; ver perfil, estadísticas y videos.
- [ ] TikTok: Test URL del webhook devuelve 200.
- [ ] TikTok: si se pidió video.upload, enviar un video de prueba a Inbox y
      confirmar el borrador en TikTok.
- [ ] YouTube: conectar; ver canal y métricas.
- [ ] Search Console: propiedad verificada (si se solicitó).
- [ ] Auth: login del dueño; signup público rechazado; callback correcto.
- [ ] Storage: bucket privado; URL firmada accesible solo con firma.
- [ ] Scheduler: un tick autenticado devuelve 200 y no duplica.
- [ ] Backups: existe backup y se probó restore aislado.

## 7. Qué no hacer

- No subas .env, capturas con tokens, logs con headers ni URLs firmadas.
- No uses una cuenta personal del instalador como cuenta de la app.
- No pidas permisos "por si acaso".
- No desactives la firma de TikTok ni la validación de origen.
- No cambies CONNECTION_ENCRYPTION_SECRET sin plan de migración.
- No uses supabase db push a ciegas sobre datos.
- No compartas Client Secret por chat.

## 8. Enlaces oficiales

- Instagram Platform: https://developers.facebook.com/docs/instagram-platform
- Instagram Login: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
- TikTok Developers: https://developers.tiktok.com/docs
- TikTok Content Posting API: https://developers.tiktok.com/doc/content-posting-api-get-started
- YouTube Data API: https://developers.google.com/youtube/v3
- YouTube Analytics: https://developers.google.com/youtube/analytics
- Search Console: https://search.google.com/search-console/about
- Supabase Auth redirects: https://supabase.com/docs/guides/auth/redirect-urls
