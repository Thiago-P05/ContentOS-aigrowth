# Changelog

Todos los cambios relevantes de ContentOS se documentan en este archivo.
El formato sigue una variante simple de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).
La versión usa [SemVer](https://semver.org/lang/es/).

## [Unreleased]

### Changed

- Los guiones y las piezas publicadas ahora usan una tabla puente N:N:
  un guion puede vincularse a varias piezas y cada pieza conserva como máximo
  un guion. La columna singular anterior queda solo como legado de rollback.
  La migración nueva forma parte de esta revisión, que queda con 43 migraciones
  de bootstrap; la release 0.1.0 histórica no la contiene.

## [0.1.0] - 2026-12-09

Primera release empaquetada para instalar en **Vercel + Supabase Cloud**.

### Added

- Guía de release en `README.md` con los 12 pasos de instalación, variables
  obligatorias/opcionales, orden de despliegue y verificación.
- Guía de infraestructura `deploy/vercel/README.md` para Supabase Cloud nuevo,
  bootstrap con `psql`, Vercel, dominio, Auth, OAuth, scheduler, smoke test y
  rollback.
- Documento de roles y aceptación `docs/OWNER-HANDOFF.md`.
- Procedimientos de operación, backups, rotación de secretos, logs e incidentes
  en `docs/OPERATIONS.md`.
- Guía de proveedores `docs/PROVIDER-SETUP.md` para Instagram/Meta, TikTok,
  YouTube y Google Search Console.
- Plantilla opcional de scheduler con Cloudflare Worker:
  `deploy/vercel/tick-worker.mjs` y su prueba `tick-worker.check.mjs`.
- `RELEASE-0.1.0.md` con alcance, requisitos, verificación y limitaciones.
- Job de CI para ejecutar la prueba del Worker con Node.js 24.
- `vercel.json` declara Fluid Compute de forma explícita.
- `/about` lee `NEXT_PUBLIC_REPOSITORY_URL` (opcional, documentada en
  `.env.example`) y no tiene URL ni usuario de GitHub hardcodeados; sin un valor
  válido no renderiza los botones de deploy.
- Metadatos de versión `0.1.0` en `package.json`.

### Changed

- Framework actualizado: `next` 16.5.1, `react` y `react-dom` 19.3.1,
  `eslint-config-next` 16.5.1, `@types/react` 19.3.3 y `@types/react-dom`
  19.3.0. La versión del producto sigue en 0.1.0.
- `next.config.ts` reduce trabajo de build y runtime: `poweredByHeader: false`,
  `serverExternalPackages` para `@modelcontextprotocol/server` y
  `experimental.optimizePackageImports` para `lucide-react`, `recharts`,
  `radix-ui` y `date-fns`.
- Se eliminó por completo la red social que no formaba parte del alcance: tipo y
  validaciones de plataformas, selector del dashboard, panel de guiones, filtros,
  fixtures, tests y documentación. La migración específica se retiró y el
  bootstrap queda en 42 migraciones.

### Fixed

- La conexión preferida ya no depende de un handle de Instagram hardcodeado.
  Sin preferencia explícita se usa la primera conexión disponible; si se pasa
  `preferredUsername`, se respeta ese valor.
- Fixtures y documentación usan cuentas genéricas (`cuenta-a`, `cuenta-b`) en
  lugar de handles personales.
- `PROJECT.md` usa `https://app.example.com` y `dueno@example.com` como
  placeholders y ya no incluye el botón de deploy con la URL real.
- Los botones de `/about` ya no apuntan a un repositorio ni a un usuario
  hardcodeado; se ocultan si `NEXT_PUBLIC_REPOSITORY_URL` falta o es inválida.
- La guía de Vercel ya no afirma que `vercel.json` "active" Fluid como si fuera
  la única fuente: se explicita y se aclara que es el default de proyectos
  nuevos.

### Security

- Se removieron de los archivos actuales el email, el dominio, los handles
  personales y la URL de repositorio hardcodeada detectados en documentación,
  código y fixtures.
- La documentación no contiene secretos, tokens, contraseñas ni URLs firmadas.
- Se documenta el cierre del registro público de Supabase Auth, el uso de
  `ALLOWED_USER_ID` y el aislamiento por workspace.
- El bootstrap conserva la guarda `FRESH ONLY`, la transacción y la verificación
  de hashes; un checkout CRLF debe resolverse con otro checkout LF, no editando
  los checksums.
- El Worker del scheduler no registra URL, header, cuerpo ni error upstream, y
  la prueba cubre configuración inválida, redirects y respuestas no 2xx.

### Notes

- Esta entrega **no** ejecutó deploy en Vercel, migraciones remotas, Docker ni
  cambios en Supabase real. La verificación es local.
- No se migran datos existentes: la instalación Vercel + Supabase Cloud asume
  una base nueva y vacía.
- El MCP remoto es opcional y no se entrega como servicio validado en VPS.
- TikTok usa Upload a Inbox, no Direct Post. YouTube es solo lectura.
- No hay SLA ni soporte 24/7.
- El commit final de la release se registra en `RELEASE-0.1.0.md`; no se inventa
  en este changelog.

