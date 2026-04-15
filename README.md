# Content OS Local

Dashboard privado para analizar contenido propio con OAuth multi-plataforma, almacenamiento en Supabase y enriquecimiento con Gemini.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- Supabase + pgvector
- Gemini API
- OAuth para Instagram y TikTok

## Requisitos

- Node.js 20+
- Proyecto Supabase creado
- Credenciales OAuth de Instagram y TikTok
- API key de Gemini

## Configuracion

1. Copia `.env.example` a `.env.local`
2. Completa todas las variables requeridas
3. Ejecuta las migraciones SQL en tu proyecto Supabase:
   - `supabase/migrations/20260326_init.sql`
   - `supabase/migrations/20260326_embeddings_3072.sql`
   - `supabase/migrations/20260328_oauth_connections.sql`
   - `supabase/migrations/20260330_phase2_performance.sql`
4. Instala dependencias:

```bash
npm install
```

## Variables nuevas importantes

- `APP_URL`: base URL publica o local de la app
- `CONNECTION_ENCRYPTION_SECRET`: secreto usado para cifrar tokens OAuth en la base
- `INSTAGRAM_CLIENT_ID` / `INSTAGRAM_CLIENT_SECRET`
- `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`

## Scripts

```bash
npm run dev
npm run build
npm run lint
npm run typecheck
npm run test
npm run sync:run
npm run task:register
```

## Sincronizacion

- Manual desde UI: boton `Sincronizar`
- CLI: `npm run sync:run`
- API: `POST /api/sync/run`
- Programada: `npm run task:register` crea una tarea semanal en Windows para correr los lunes a las 09:00

La carga inicial toma contenido publicado desde `2025-12-01T00:00:00-03:00`.

## Account

- La pagina `Account` centraliza la conexion OAuth de plataformas.
- Instagram permite multiples cuentas conectadas.
- TikTok usa una sola conexion activa en este v1.
- Los tokens de usuario quedan cifrados en Supabase.

## Acceso privado

- Si `AUTH_USERNAME`, `AUTH_PASSWORD` y `AUTH_SECRET` estan definidos, toda la app y los endpoints internos quedan protegidos por login.
- La sesion se guarda en una cookie `httpOnly` de sesion.
- Para cerrar sesion, usa el boton `Salir` de la sidebar.

## Estructura

- `src/app`: rutas web y API
- `src/components`: layout y bloques de UI
- `src/lib`: clientes, OAuth, repositorio, pipeline y utilidades
- `scripts`: automatizaciones locales
- `supabase/migrations`: esquema SQL
