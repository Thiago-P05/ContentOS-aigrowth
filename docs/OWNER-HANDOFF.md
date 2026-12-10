# Entrega al dueño — ContentOS 0.1.2 en VPS

Esta nota define qué recibe el dueño de la instalación, qué queda fuera de la entrega, cómo se acepta y cómo se protegen los datos. Está pensada para una instalación **self-hosted** con Supabase en el mismo VPS, no para Supabase Cloud ni para Vercel.

**Release:** 0.1.2
**Rama:** `fix/script-publications-vps` (base `vps-0.1.0`)
**Commit base:** `2ca913f`
**Commit de release:** el del tag `v0.1.2-vps` al publicar. Hasta entonces, el commit registrado en `RELEASE-0.1.2.md`. Completar antes de firmar.
**Dominio de la app:** `APP_DOMAIN` (placeholder)
**Dominio de la API:** `API_DOMAIN` (placeholder)
**Instalador:** `NOMBRE DEL INSTALADOR`
**Dueño:** `NOMBRE DEL DUEÑO`

> No completes este documento con contraseñas, tokens, claves de API, URLs firmadas ni correos personales. Los secretos se entregan por un gestor de contraseñas, no por este archivo.

## 1. Roles

- **Instalador:** prepara el VPS, ejecuta el bootstrap, configura TLS, SMTP, backups, smoke y deja evidencia. No es el titular de las cuentas sociales ni de los datos.
- **Dueño:** decide qué cuentas se conectan, autoriza apps OAuth, recibe la contraseña por un canal seguro, valida los datos y firma la aceptación.
- **Quien mantiene después:** puede ser el instalador u otra persona. Debe recibir accesos, runbook y backups, y saber que el daemon Docker equivale a root.

## 2. Qué se entrega

- [ ] VPS Linux con Docker Engine y Compose >= 2.24.4, con la release 0.1.2 en el commit/tag acordado.
- [ ] Stack Supabase self-hosted funcionando en el mismo host: Postgres, Auth, Storage, API y gateway.
- [ ] ContentOS accesible por HTTPS en `https://APP_DOMAIN`, con Caddy como único publicador.
- [ ] Usuario titular creado en Auth y `owner.uuid` respaldado. La contraseña se entrega por el gestor de contraseñas.
- [ ] `$SB/.env` y `$BASE/app.env` con permisos `0600`, en rutas privadas fuera del repositorio.
- [ ] SMTP configurado y probado (si el dueño aportó proveedor) o documentado como pendiente.
- [ ] Backups configurados según [OPERATIONS.md](OPERATIONS.md), con al menos un backup inicial y una prueba de restore aislado **si se pudo ejecutar**.
- [ ] Evidencia del smoke: fecha, commit, dominios, versiones y resultados, sin secretos.
- [ ] MCP configurado según [deploy/self-hosted/MCP.md](../deploy/self-hosted/MCP.md): OAuth Server, hook de audiencia, JWKS, cliente registrado y verificación; o documentado como pendiente de prueba E2E.
- [ ] Documentación: [README de release](../README.md), [self-hosted](../deploy/self-hosted/README.md), [MCP self-hosted](../deploy/self-hosted/MCP.md), [estado](../deploy/self-hosted/STATUS.md), [operaciones](OPERATIONS.md), [proveedores](PROVIDER-SETUP.md).
- [ ] Lista de cuentas conectadas y su estado, sin tokens.
- [ ] Contacto y procedimiento para incidentes y ventana de mantenimiento.

## 3. Qué NO se entrega

- **Instagram con una app nueva.** 0.1.2 solo soporta una app **existente** de Meta con Instagram Login. Las apps nuevas usan Unified Login y no son compatibles; sin app existente, Instagram no se conecta, lee ni publica.
- [ ] **MCP probado E2E en producción.** 0.1.2 conserva el MCP de 0.1.1 (OAuth Server, hook de audiencia, JWKS, clientes privados y consentimiento), pero la prueba real de discovery, PKCE, refresh, audiencia y `list_connections` queda pendiente hasta ejecutar [deploy/self-hosted/MCP.md](../deploy/self-hosted/MCP.md) en un VPS descartable. No se promete a terceros sin esa evidencia.
- [ ] **Supabase Cloud**, organización, proyecto, facturación o panel alojado. Esta instalación es self-hosted.
- [ ] **Alta disponibilidad, réplicas, failover, SLA o soporte 24/7.** Es una sola instancia.
- [ ] **Backup automático gestionado.** El backup es responsabilidad del dueño/operador; el runbook no es un servicio.
- [ ] **Restore validado** hasta que se ejecute y documente en un host aislado.
- [ ] **Migración de datos históricos** de otra instalación. 0.1.2 es fresh-only.
- [ ] **Migración de vínculos N:N** aplicada en una base existente solo con la ventana y el chequeo de [docs/OPERATIONS.md](OPERATIONS.md#71-migración-de-vínculos-nn-de-guiones-012); no es un upgrade soportado.
- [ ] **Upgrade de Supabase** o de una instalación PG15/17 existente.
- [ ] **Apps OAuth aprobadas** por Meta, TikTok o Google. El dueño debe ser administrador y completar revisiones.
- [ ] **Dominio, DNS, correo, certificados legales, privacidad o términos.** Son responsabilidad del dueño.
- [ ] **Credenciales de las cuentas sociales.** Se conectan por OAuth, no se entregan contraseñas.
- [ ] **Publicación real de contenido** como parte del smoke. Requiere autorización explícita y cuenta de prueba.

## 4. Criterios de aceptación

La entrega se acepta cuando el dueño puede verificar, en la instancia entregada:

- [ ] El login del titular funciona por HTTPS y el dashboard abre.
- [ ] Un usuario no autorizado no accede al área privada y el signup público está cerrado.
- [ ] El dominio de la API responde por HTTPS y `/auth/v1/admin/*` no está expuesto.
- [ ] Se puede subir y descargar un objeto de prueba en el bucket privado, y una URL firmada funciona sin hacer público el bucket.
- [ ] Instagram, TikTok y/o YouTube se conectan con las apps y permisos acordados; los callbacks coinciden exactamente.
- [ ] El scheduler/tick está activo y no duplica la ejecución del día.
- [ ] El flujo MCP de [deploy/self-hosted/MCP.md](../deploy/self-hosted/MCP.md) funciona: JWKS, discovery, consentimiento, PKCE, `list_connections`, refresh y rechazo de audiencia incorrecta.
- [ ] SMTP envía una recuperación de contraseña al correo del dueño (si se configuró).
- [ ] Existe un backup completo y se ejecutó una prueba de restore aislado, o quedó documentado como pendiente con fecha.
- [ ] El dueño recibió accesos, contraseña y documentación por canales seguros.
- [ ] El dueño conoce las limitaciones de MCP, SMTP y restore.

Los ítems no verificados no se marcan como aprobados. Si algo falla, se documenta el fallo, el impacto y el plan.

## 5. Seguridad y datos

- **Secretos:** `SUPABASE_SERVICE_ROLE_KEY`, `CONNECTION_ENCRYPTION_SECRET`, `CRON_SECRET`, secretos OAuth, `SMTP_PASS`, `JWT_KEYS`/`JWT_JWKS`, `mcp-client.json` y claves de backup nunca se comparten por chat, correo, capturas, issues o commits. Se guardan en un gestor de contraseñas.
- **Docker:** quien accede al daemon puede leer secretos y montar el host. Limitá el grupo `docker`, el SSH y el acceso físico.
- **Red:** solo Caddy publica 80/443. No abras Postgres, pooler, Studio, gateway interno ni 3000. Verificá el firewall del proveedor además de `ufw`.
- **TLS:** usá el dominio canónico, sin aliases ni IP. Renová y monitoreá los certificados.
- **Backups:** contienen datos personales y secretos. Cifralos fuera del host, restringí acceso y probá restore. La base sola no recupera Storage.
- **Datos personales:** correos, métricas, comentarios, transcripciones y objetos de Storage pueden ser datos personales. Definí base legal, retención, acceso y borrado con el dueño. No los uses para entrenar modelos ni los compartas sin autorización.
- **Cuentas sociales:** se conectan por OAuth. El dueño puede revocar el acceso desde el proveedor. No se guardan contraseñas de redes sociales.
- **Incidentes:** si se expone un secreto o el host, aislá, rotá y documentá. El procedimiento está en [OPERATIONS.md](OPERATIONS.md#8-incidentes).
- **Baja:** al terminar la relación, revocá SSH, claves de API, OAuth, SMTP y backups; entregá o destruí los datos según el acuerdo.

## 6. Traspaso y firma

Antes de firmar, el instalador debe hacer una sesión de traspaso con el dueño:

1. Mostrar la app, el dashboard y el estado de los servicios.
2. Mostrar dónde viven los backups y cómo se restauran, sin exponer secretos.
3. Confirmar quién administra DNS, VPS, Supabase self-hosted y apps OAuth.
4. Confirmar el canal de incidentes y la ventana de mantenimiento.
5. Entregar contraseñas y claves por el gestor acordado.
6. Acordar qué limitaciones quedan pendientes y con qué fecha.

**Firma de aceptación**

| Rol | Nombre | Fecha | Firma |
|---|---|---|---|
| Instalador |  |  |  |
| Dueño |  |  |  |
| Mantenimiento (si aplica) |  |  |  |

**Referencia de la entrega**

- Commit/tag:
- Dominios:
- Fecha del smoke:
- Backup inicial:
- Restore probado: sí / no / pendiente (fecha)
- SMTP probado: sí / no / pendiente (fecha)
- MCP: implementado en 0.1.1 y conservado en 0.1.2; probado E2E: sí / no / pendiente (fecha)

---

No firmes este documento si contiene contraseñas, tokens o datos personales. Adjuntá la evidencia del smoke en un archivo separado y sin secretos.