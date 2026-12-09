# Release 0.1.0 — ContentOS en Vercel + Supabase Cloud

| Campo | Valor |
| --- | --- |
| Versión | **0.1.0** |
| Fecha | **2026-12-09** |
| Rama de release | `contentos-vercel` |
| Base | `origin/contentos-vercel` en `d36d2fa` |
| Commit de release | **`COMMIT`** (se completa al publicar el tag; no inventar) |
| Estado | Release preparada y verificada localmente; **no desplegada** en servicios reales |
| Tipo | Instalación nueva, sin migración de datos |

## 1. Resumen

ContentOS 0.1.0 empaqueta una instalación reproducible de la app en **Vercel**
con **Supabase Cloud**. La base se crea vacía con un bootstrap transaccional y
la app se configura con variables de entorno, Auth, Storage, dominio y OAuth
opcional. El scheduler cada minuto es opcional y usa un Cloudflare Worker.

La release incluye documentación para dos audiencias:

- **Instalador/a**: infraestructura, base, deploy, dominio, variables, smoke
  test y rollback.
- **Dueño/a**: decisiones, accesos, aceptación y límites.

## 2. Alcance

### Incluido

- Guía paso a paso en [README.md](README.md).
- Guía de infraestructura en [deploy/vercel/README.md](deploy/vercel/README.md).
- Bootstrap fresco con `psql` y guarda `FRESH ONLY`.
- Configuración de Vercel con la rama `contentos-vercel`, Node.js 24 y pnpm
  11.2.2.
- Variables obligatorias y opcionales documentadas, sin secretos.
- Auth con titular único, registro público cerrado y allowlist por UUID.
- Buckets privados `publication-videos`, `script-assets` y
  `workspace-logos`.
- Callbacks OAuth para Instagram, TikTok y YouTube, con enlaces a
  [docs/PROVIDER-SETUP.md](docs/PROVIDER-SETUP.md).
- Scheduler opcional con Cloudflare Worker y prueba local.
- Procedimientos de backup, rollback, rotación de secretos, logs e incidentes
  en [docs/OPERATIONS.md](docs/OPERATIONS.md).
- Roles, aceptación y límites en [docs/OWNER-HANDOFF.md](docs/OWNER-HANDOFF.md).
- Sanitización de handles, email y dominio en documentación y fixtures.
- `vercel.json` con Fluid Compute explícito.
- `/about` usa `NEXT_PUBLIC_REPOSITORY_URL` opcional; sin URL válida no muestra
  botones de deploy.
- CI con validación de lint, tipos, tests, build y Worker.
- Framework actualizado a Next.js 16.5.1 con React 19.3.1 y `@types/react`
  19.3.3; la versión del producto sigue en 0.1.0.
- `next.config.ts` con `poweredByHeader: false`, `serverExternalPackages` para
  el SDK de MCP y `optimizePackageImports` para los paquetes de UI e iconos.
- Se retiró del producto la red social fuera de alcance (código, UI, tests,
  fixtures, migración y documentación). El bootstrap queda en 42 migraciones.

### Fuera de alcance

- Conexión de Instagram con una app nueva de Meta basada en Unified Login. 0.1.0 solo soporta apps existentes con Instagram Login; sin una, Instagram no se conecta, lee ni publica.
- Migración de datos de una instalación existente.
- Supabase self-hosted o Postgres genérico para el bootstrap.
- Instalación VPS validada en esta release.
- MCP desplegado y validado como servicio en VPS.
- Publicación directa en TikTok (solo Inbox).
- Publicación en YouTube (solo lectura).
- SLA, soporte 24/7 o compromiso de disponibilidad.
- Aprobación de App Review de Meta, TikTok o Google.
- Certificación legal, fiscal o de privacidad.

## 3. Requisitos

- Acceso autorizado a la rama `contentos-vercel`.
- Node.js 24 y pnpm 11.2.2.
- Python 3 y `psql` de PostgreSQL 15+.
- Proyecto Supabase Cloud nuevo, con Auth y Storage.
- Proyecto Vercel y, para producción, un dominio con DNS.
- Cuenta Cloudflare Workers solo si se habilita el scheduler.
- Apps de proveedores solo si se habilitan OAuth y publicación.

## 4. Orden de despliegue

1. Checkout LF de la release.
2. Supabase Cloud nuevo.
3. Bootstrap y verificación de esquema/buckets.
4. Titular de Auth y cierre de signup.
5. Proyecto Vercel, rama, Node 24 y pnpm.
6. Variables de Production.
7. Deployment.
8. Dominio, DNS y TLS.
9. Site URL y redirect de Supabase Auth.
10. Callbacks OAuth y Search Console.
11. Scheduler opcional.
12. Smoke test, backup y aceptación.

El detalle está en [README.md](README.md) y
[deploy/vercel/README.md](deploy/vercel/README.md).

## 5. Verificación de la release

### 5.1 Comandos ejecutados localmente

```sh
pnpm install --frozen-lockfile
pnpm turbo:check
pnpm turbo:build
node --test deploy/vercel/tick-worker.check.mjs
```

El build se ejecutó con variables **dummy** de CI, nunca con secretos:

```text
SUPABASE_URL=https://dummy.supabase.co
SUPABASE_SERVICE_ROLE_KEY=dummy
AUTH_SECRET=dummy-secret-for-ci-build-only
AUTH_USERNAME=ci
AUTH_PASSWORD=ci
```

### 5.2 Resultados

| Control | Resultado |
| --- | --- |
| `pnpm install --frozen-lockfile` | **OK**, exit 0. Lockfile verificado; 857 paquetes. |
| `pnpm turbo:check` | **OK**, exit 0. Lint, typecheck y Vitest completaron; 4 warnings de lint preexistentes, sin fallos. |
| `pnpm turbo:build` | **OK**, exit 0. Next.js 16.5.1 compiló y generó las rutas. Build total 37.6 s sobre `.next` vacío (Turbopack 11.2 s + TypeScript 17.8 s); es una medición local, no un benchmark de runtime. Emitió logs no bloqueantes `[workspaces] page load failed: SecurityError`. |
| `node --test deploy/vercel/tick-worker.check.mjs` | **OK**, 3 tests pasaron. |
| Bootstrap en clon LF | **OK**. SQL válido con 42 migraciones, `FRESH ONLY`, `begin;`/`commit;` y los tres buckets. |
| Bootstrap en checkout CRLF actual | **Falla de forma esperada** con `20260409_remove_youtube_support.sql changed: review fresh-only exception`. Se resuelve con un checkout LF; no se editaron hashes. |
| Secretos o datos personales en archivos actuales | **Sin hallazgos** en la búsqueda de email, dominio, handles y URL de repositorio de la sección 7. |

La prueba del Worker cubre: un GET con bearer, redirect manual y timeout; rechazo
de configuración inválida antes de la red; rechazo de 3xx/401/500 y excepción
upstream sin filtrar detalles.

### 5.3 Qué no se ejecutó

- Deploy real en Vercel.
- Creación o migración en Supabase Cloud.
- Docker, `docker compose` o `deploy/smoke-bootstrap.sh`.
- OAuth real con Meta, TikTok o Google.
- Cron real en Cloudflare.
- Restore real de un backup.

Estos puntos requieren cuentas y autorización del dueño. No se declaran como
pasados.

## 6. Limitaciones conocidas

- TikTok Inbox no es Direct Post: el usuario termina en TikTok.
- YouTube es solo lectura.
- El MCP remoto es opcional y no está validado en VPS.
- La cobertura E2E es parcial; el smoke test manual es obligatorio.
- Vercel Hobby y Supabase Free tienen límites y pueden pausar o agotar cuota.
- El bootstrap no llena el historial de migraciones de Supabase; hay que guardar
  la revisión y el manifiesto.
- Un checkout CRLF falla el bootstrap por los hashes de dos migraciones
  históricas. Es intencional y está documentado.
- La app no incluye chatbot interno.
- Los proveedores sociales pueden cambiar permisos, cuotas o requisitos.

## 7. Revisión de datos y secretos

Se buscaron y removieron de los archivos actuales:

- Email personal en documentación.
- Dominio real de producción.
- Handles de Instagram personales en código, tests y planes.
- Botón/URL de deploy con datos reales en `PROJECT.md` y en `/about`.

Los documentos usan `https://app.example.com`, `dueno@example.com`,
`cuenta-a` y `cuenta-b` como placeholders. Las URLs de test con
`example.com` o `example.test` no son datos reales. El botón de `/about` ya no
conserva una URL hardcodeada: usa `NEXT_PUBLIC_REPOSITORY_URL` (opcional) y se
oculta si falta o es inválida. No se agregaron datos nuevos.

No se incluyen secretos, tokens, contraseñas ni URLs firmadas en esta release.

## 8. Próximos pasos

1. Publicar la rama `contentos-vercel` con esta release.
2. Crear el tag `v0.1.0` y reemplazar `COMMIT` por el hash real.
3. Ejecutar una instalación de prueba en un Supabase Cloud y Vercel nuevos.
4. Registrar evidencia del smoke test (sin secretos).
5. Completar la firma de [docs/OWNER-HANDOFF.md](docs/OWNER-HANDOFF.md).
6. Si se habilita el scheduler, verificar una ejecución elegible real.
7. Programar backup y prueba de restore.
8. Abrir la siguiente release para MCP/VPS y publicación directa si se decide.

## 9. Rollback

- **App**: Instant Rollback de Vercel al deployment anterior elegible; revisar
  variables y compatibilidad. No revierte Supabase ni Storage.
- **Base**: restore desde backup en un proyecto aislado, con aprobación y
  scheduler detenido. No hay rollback automático de migraciones.
- **Scheduler**: deshabilitar el trigger del Worker y confirmar la propagación.
- **Secretos**: rotar, actualizar consumidores y redesplegar.

El procedimiento completo está en [docs/OPERATIONS.md](docs/OPERATIONS.md).

## 10. Criterio de aceptación de la release

La release se considera lista para instalar cuando:

- [ ] El README y `deploy/vercel/README.md` permiten seguir el despliegue sin
      decisiones implícitas.
- [ ] `docs/PROVIDER-SETUP.md`, `docs/OWNER-HANDOFF.md` y
      `docs/OPERATIONS.md` cubren proveedores, aceptación y operación.
- [ ] No hay secretos ni datos personales en los archivos actuales.
- [ ] CI local pasa o el fallo está documentado y es reproducible.
- [ ] La versión 0.1.0 está identificada en `package.json`, `CHANGELOG.md` y
      este documento.
- [ ] El commit real se completa antes de publicar.

## 11. Firma

```text
Release: ContentOS 0.1.0
Rama: contentos-vercel
Commit: COMMIT
Fecha: ____ / ____ / ________

Preparado por: ______________________________
Revisado por: ________________________________
Aprobado por: _______________________________
```