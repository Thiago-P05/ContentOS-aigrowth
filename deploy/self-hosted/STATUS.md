# Self-hosted VPS: estado y requisitos de MCP

La [guía self-hosted](README.md) describe el flujo fresh, sus scripts y el
smoke en un VPS descartable. La ruta existe pero sigue siendo experimental:
no se ejecutó el stack completo ni se probaron backups/restauración. No usar
el bootstrap sobre una base existente. Esta nota conserva los requisitos de
MCP, que aún no está listo ni probado.

## OAuth Server para MCP: requisitos, no habilitado ni probado

`MCP.md` sigue siendo el contrato. En el stack oficial fijado, el gateway
contiene rutas de OAuth tanto en
`/auth/v1/.well-known/oauth-authorization-server` como en
`/.well-known/oauth-authorization-server/auth/v1`. Caddy permite ambas,
junto con `/auth/v1/oauth/authorize`, `token`, `userinfo` y los endpoints
de consentimiento protegidos bajo `/auth/v1/oauth/authorizations/`. Bloquea
`/auth/v1/oauth/clients/register` y `/auth/v1/admin/*` desde Internet.

Para habilitarlo en una implementación posterior:

1. Configurar `SITE_URL=https://<app>`, `API_EXTERNAL_URL=https://<api>/auth/v1`,
   `APP_URL=https://<app>` y `MCP_SERVER_URL=https://<app>/mcp` exactos.
2. Activar en Auth `GOTRUE_OAUTH_SERVER_ENABLED=true`,
   `GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent` y mantener
   `GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=false`. El Compose
   oficial los deja comentados; no alcanza con ponerlos en el env.
3. Crear y conectar un Custom Access Token Hook con privilegios mínimos:
   conservar todos los claims y cambiar únicamente `aud` a la URL exacta de
   `MCP_SERVER_URL` cuando `claims.client_id` exista; tokens sin cliente
   mantienen su audiencia. El hook, sus grants y su configuración aún no
   están implementados aquí.
4. Para OIDC con scope `openid`, configurar las claves asimétricas oficiales
   y JWKS en Auth y verificadores; no basta generar las nuevas variables
   si no se conectan a los servicios. Mantener los JWT legacy que la app usa.
   `utils/add-new-auth-keys.sh` también rota las claves `sb_`: coordinarlo
   antes del primer arranque y nunca volcar claves al log.
5. Registrar cada cliente estáticamente por Auth Admin en red privada con su
   redirect URI exacta; guardar secretos de clientes confidenciales de forma
   segura. No abrir el endpoint administrativo ni el registro dinámico en
   Caddy. Debe prepararse una herramienta segura para ello.
6. Probar discovery, PKCE, consentimiento, issuer, refresh, firma JWKS,
   audiencia exacta, JWT normal sin cambiar y rechazo de audiencia incorrecta
   de extremo a extremo. **Nada de esto se ha probado**.

Referencias: [Docker oficial](https://supabase.com/docs/guides/self-hosting/docker),
[OAuth self-hosted](https://supabase.com/docs/guides/self-hosting/self-hosted-oauth-server),
[claves nuevas](https://supabase.com/docs/guides/self-hosting/self-hosted-auth-keys),
[API_EXTERNAL_URL](https://supabase.com/changelog/47093-self-hosted-supabase-api-external-url-to-include-auth-v1).
