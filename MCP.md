# ContentOS MCP

El servidor MCP remoto se publica en `https://<tu-dominio>/mcp`. Es privado: expone contexto de contenido para agentes autorizados y les permite crear o editar guiones. No expone payloads crudos, media privada ni credenciales de las redes sociales.

> Para Supabase self-hosted en VPS, seguí el runbook [deploy/self-hosted/MCP.md](deploy/self-hosted/MCP.md). Este documento sigue siendo el contrato del endpoint.

## Configuracion

1. Configura `APP_URL` y `MCP_SERVER_URL` con URLs HTTPS. `MCP_SERVER_URL` debe ser la URL exacta del endpoint, por ejemplo `https://app.example.com/mcp`.
2. En Supabase, habilita **Authentication > OAuth Server** y configura el authorization path como `/oauth/consent`.
3. Usa el endpoint de autorizacion de Supabase como authorization server: `https://<project-ref>.supabase.co/auth/v1`.
4. Configura una Custom Access Token Hook para los tokens OAuth. Debe conservar los claims existentes y cambiar `aud` a la URL exacta de `MCP_SERVER_URL` cuando la solicitud tenga `client_id`. El MCP rechaza cualquier token cuya audiencia no coincida.
5. Registra primero los clientes OAuth que vayas a usar, con sus redirect URIs exactas. Dynamic Client Registration solo debe activarse cuando necesites conectar clientes desconocidos.

El recurso protegido se anuncia en `/.well-known/oauth-protected-resource/mcp`. Los clientes MCP usan ese documento para descubrir Supabase OAuth y completar PKCE.

El endpoint usa el SDK MCP v2 con protocolo 2026-07-28 y acepta clientes stateless de la familia 2025 en la misma URL. Verifica que el proxy preserve el encabezado `Host` público exacto; se rechazan hosts distintos y `Origin` distinto al origen de `MCP_SERVER_URL`, sin confiar en encabezados forwarded. Las respuestas son privadas y no cacheables; el cuerpo HTTP se limita a 64 KiB.

Si `MCP_SERVER_URL` no está definida, la configuración existente deriva el endpoint de `APP_URL`; esa URL efectiva también determina la audiencia y la validación de host/origen.

## Tools

- `list_connections`
- `list_scripts`
- `create_script`
- `update_script`
- `get_business_brief`
- `search_content`
- `get_content_detail`
- `get_content_transcript`
- `get_content_thumbnail`
- `get_performance_overview`
- `get_script_context`
- `get_script`
- `list_script_workflow_columns`
- `find_related_content`, `get_content_comparison`, `get_video_frames`
- `link_transcript`, `unlink_transcript`, `list_transcript_links`

### Compartir una transcripción entre redes

Aplicá la migración de vínculos en Supabase antes de usar esta función. En el MCP normal, buscá candidatos con `find_related_content` y compará entre dos y seis publicaciones con `get_content_comparison`. Revisá los textos, la fecha, la duración y las imágenes con `get_content_thumbnail` o `get_video_frames`. Los fotogramas dependen de que el servidor pueda acceder al archivo; el reproductor incrustado por sí solo no alcanza. Una coincidencia visual no prueba que el audio sea el mismo.

`link_transcript` recibe `sourceId` (original), `targetId` (destino) y cuatro observaciones: `duration`, `publicationDate`, `text` y `visual`. Indicá qué evidencia falta. `unlink_transcript` recibe ambos IDs y `reason`. Ambas herramientas crean **propuestas**. No existe una herramienta MCP para aprobarlas.

En **Biblioteca → Vínculos de transcripción** (`/content/links`), abrí los dos videos y comprobá que el audio coincida. Aprobá o rechazá cada propuesta. El vínculo comparte una referencia, no una copia: los cambios del original se reflejan en el destino. Quitar el vínculo no borra el original ni modifica las métricas. `list_transcript_links` distingue propuestas pendientes de vínculos activos.


Las herramientas de contexto son read-only. `create_script` y `update_script` solo gestionan guiones: validan cuentas activas y piezas de Biblioteca asociadas. `create_script` exige `agentName`; en `update_script` es opcional. Proporcionar `content` en `update_script` reemplaza el documento completo, incluidos bloques e imágenes. Un guion puede estar vinculado a varias piezas; `sourceContentItemId` agrega un vínculo sin borrar los demás, y en `update_script` el valor `null` solo desvincula si el guion tiene exactamente una pieza. Las respuestas incluyen `sourceContentItemIds` y conservan `sourceContentItemId` como alias cuando hay un único vínculo. No pueden publicar contenido, modificar cuentas ni acceder a credenciales. `get_content_transcript` pagina el texto y `get_script_context` limita las referencias y extractos para proteger el contexto del agente.

Las escrituras de guiones quedan autorizadas por la conexión OAuth y el contrato de herramientas; no hay un paso adicional de consentimiento por operación en este endpoint. Revisar ese riesgo antes de habilitar clientes que puedan escribir; esta migración no modifica el flujo externo de consentimiento.

### Composición declarativa inspirada en Code Mode

Opcionalmente usa `/mcp?codemode=true`, con la misma audiencia OAuth sin query. En lugar del catálogo habitual expone solo `search` y `execute`. `search` filtra operaciones y devuelve sus esquemas. `execute` recibe `{"steps":[{"operation":"list_scripts","input":{}}]}`: admite hasta seis lecturas o una única escritura explícita y valida todos los pasos antes de ejecutarlos. No solicita aprobación por herramienta ni por paso. Los handlers de operaciones ejecutados intentan registrar su propia auditoría, igual que en modo normal.

El JSON de pasos tiene límite de 48 KiB y el resultado compuesto de 256 KiB. En fallos de paso o exceso de salida, `execute` devuelve `isError: true`, resultados parciales que quepan y `sideEffects` (`none`, `possible` o `confirmed`, relativos a escrituras de dominio, no a los intentos de auditoría). Una escritura fallida puede haberse aplicado; si fue exitosa pero la salida excedió el límite se indica `confirmed`. Verifica su estado antes de repetirla. No hay referencias entre pasos, ejecución recursiva, JavaScript arbitrario, sandbox, Workers, SQL, archivos ni HTTP genérico. Las miniaturas, los fotogramas y las herramientas `prospectsos_` no participan en composición. Las herramientas originales siguen disponibles en `/mcp` sin ese parámetro. Los lotes JSON-RPC HTTP se rechazan; envía solicitudes individuales.

## Seguridad

- Solo puede autorizar el usuario configurado en `ALLOWED_USER_ID` o `ALLOWED_USER_EMAIL`.
- Se valida firma, emisor, vencimiento, `client_id` y audiencia del JWT de Supabase.
- Los handlers de las operaciones ContentOS intentan insertar en `mcp_audit_events` identidad, nombre de herramienta, cuenta cuando corresponde, estado, duración y cantidad de resultados cuando está disponible; no almacenan argumentos, prompts ni transcripciones. La auditoría es best-effort: un fallo de inserción no bloquea la operación. Rechazos de autenticación, validación y `search`/`execute` en sí no generan ese registro; los pasos efectivamente despachados sí lo intentan. Los tools `prospectsos_` delegan su auditoría al servicio remoto según `MCP-COMPOSITION.md`.
- Supabase usa los scopes estándar `openid`, `profile` y `email` para identificar al usuario. El control efectivo del acceso es el conjunto limitado de herramientas del servidor y la validacion de bearer token.
- La version actual sigue siendo monousuario. No conectar cuentas de terceros hasta migrar el modelo de datos a ownership por workspace y RLS por usuario.

Revoca cada cliente autorizado desde **Agentes > Clientes conectados** o desde **Authentication > OAuth Apps** en Supabase.
