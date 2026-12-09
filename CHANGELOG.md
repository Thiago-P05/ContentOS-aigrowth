�# Changelog

Todos los cambios relevantes de ContentOS se documentan en este archivo.

## 0.1.0 � 2026-12-09

Primera release empaquetada para instalar ContentOS con Supabase self-hosted en un VPS Linux. Es una instalación **fresh-only** y experimental: no se ejecutó el stack completo en un VPS real ni se probaron login, Storage, OAuth, MCP, backups o restore de extremo a extremo.

### Agregado

- Paquete `deploy/self-hosted` para instalar Supabase self-hosted y ContentOS en el mismo VPS, sin Supabase Cloud.
- `setup.py` con comandos `init`, `check-mounts`, `check-ports`, `owner` y `app`.
- Overrides de Compose que evitan publicar Postgres, pooler, Studio, gateway interno y puerto 3000; solo Caddy publica 80/443.
- Bootstrap SQL fresco con validación de lista/hashes y guarda `FRESH ONLY`.
- Caddy para el dominio de la app y el dominio de la API, con bloqueo de rutas administrativas y de registro dinámico.
- Tick interno de scheduler y `CRON_SECRET` compartido entre app y tick.
- Guía de instalación paso a paso en el README de release.
- Documentación de entrega, operaciones, proveedores y estado del stack.
- Sección SMTP con edición de `$SB/.env`, recreación de `auth` y prueba de recuperación.
- Runbook de backup/restore con DB completa, Storage, ambos `.env`, `owner.uuid`, volumen `db-config` y volúmenes de Caddy.

### Cambiado

- Se actualizó Next.js a 16.5.1, React a 19.3.1 y se activaron optimizaciones de imports; se retiró la red social fuera de alcance del código, UI, tests y migraciones.
- `preferred-connection` dejó de depender de un handle de Instagram hardcodeado: ahora usa la primera conexión disponible si no hay una selección explícita.
- Los fixtures de dashboard usan nombres de cuenta genéricos.
- El antiguo README técnico pasó a `PROJECT.md`; el nuevo `README.md` es la guía de la release VPS.
- La sección Vercel de `PROJECT.md` ya no enlaza a un archivo inexistente en esta rama: indica la rama `contentos-vercel` y su propia guía.
- `INSTAGRAM_GRAPH_API_VERSION` de la guía de proveedores se alineó con el valor por defecto del código (`v25.0`).
- `docs/PROVIDER-SETUP.md` se normalizó a UTF-8 sin BOM.

### Seguridad

- Se quitaron handles y datos personales de la documentación y de los fixtures de pruebas.
- Los documentos de release usan dominios, correos y rutas de ejemplo.
- El bootstrap y los scripts no imprimen secretos; el owner se crea por la red privada y la contraseña no se guarda.
- SMTP se entrega no funcional a propósito hasta configurar un proveedor real.

### Conocido / limitado

- **MCP no operativo:** faltan OAuth Server, hook de audiencia, JWKS/claves asimétricas, registro privado de clientes y pruebas del flujo.
- **SMTP requiere proveedor:** sin configurarlo no hay invitaciones ni recuperación de contraseña; la app no tiene pantalla de recuperación en esta versión.
- **Backup/restore no probados:** la base sola no recupera Storage.
- **Sin ruta de actualización:** 0.1.0 es fresh-only; no hay upgrade de Supabase ni de una instalación existente.
- **Sin alta disponibilidad ni backup gestionado.**