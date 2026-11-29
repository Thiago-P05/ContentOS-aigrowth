# Use prospectsOS through the existing ContentOS MCP

ContentOS keeps its existing `/mcp` endpoint and original tools, with `get_script` and `list_script_workflow_columns` added. When explicitly configured for the authenticated ContentOS user, it also registers seven `prospectsos_` tools. No second client connection, OAuth audience change, database credential sharing, or schema migration is required by this change. The integration is disabled until the server configuration below is complete.

The optional `/mcp?codemode=true` mode is **inspired by Code Mode**: it exposes a bounded declarative JSON `search`/`execute` interface, not JavaScript execution or Cloudflare Workers. It intentionally excludes all `prospectsos_` actions; use the regular endpoint for the existing bridge. See `MCP.md` for limits and security.

## Required server configuration

The values below are **placeholders, not working credentials or verified identities**. Configure deployment secrets manually; do not put them in client settings, MCP client headers, source control, or `NEXT_PUBLIC_*` variables.

| ContentOS variable | Required value |
|---|---|
| `CONTENTOS_BRIDGE_URL` | `https://<prospects-host>/api/integrations/contentos/tools` |
| `CONTENTOS_BRIDGE_KEY` | `<dedicated-random-32-byte-key-encoded-as-64-lowercase-hex-characters>` |
| `CONTENTOS_BRIDGE_SOURCE_USER_ID` | `<existing-allowed-ContentOS-auth-user-UUID>` |

| prospectsOS variable | Required value |
|---|---|
| `CONTENTOS_BRIDGE_URL` | The exact same HTTPS URL as the ContentOS value above |
| `CONTENTOS_BRIDGE_KEY` | The same dedicated bridge key, not an OAuth token or Supabase key |
| `CONTENTOS_BRIDGE_SOURCE_USER_ID` | The exact same ContentOS user UUID as above |
| `CONTENTOS_BRIDGE_TARGET_USER_ID` | `<existing-allowlisted-prospectsOS-auth-user-UUID>` |

Do not assume the two users have the same UUID or belong to the same database. Verify each in its application's existing Supabase Auth project. prospectsOS resolves the target using its own server-side Auth Admin client on every request and checks its existing `ALLOWED_USER_ID` / `ALLOWED_USER_EMAIL` policy. Missing, deleted, unmapped, or non-allowlisted users fail closed.

No prospectsOS database URL or service-role key is added to ContentOS. Each application's existing Supabase configuration stays in that application. Keep both public OAuth endpoints, issuer settings, protected-resource metadata, and client-to-audience mappings unchanged.

## Remaining deployment steps — not performed by this implementation

1. Verify the source and target identities above. Confirm the prospectsOS deployment already has the existing MCP audit/idempotency tables described by `20260726230057_mcp_audit_and_idempotency.sql`; this change neither applies nor creates a migration. If that prerequisite is absent, stop and arrange a separately authorized database change.
2. Generate a fresh, dedicated 32-byte random key using a trusted secret manager and store its lowercase hexadecimal representation in the two server secret settings above. Do not reuse any existing OAuth, webhook, MCP, or Supabase secret. Configure logging/APM to redact the service-key header and avoid logging request bodies or credentials.
3. Deploy the reviewed `sistema-prospeccion-main-2` backend changes using the project's normal deployment process. Set its four `CONTENTOS_BRIDGE_*` values. The canonical HTTPS request URL must exactly match `CONTENTOS_BRIDGE_URL`, including path and absence of query. The route rejects browser `Origin` headers and does not trust forwarded headers to override its checks. Verify canonical URL handling at the deployment's reverse proxy rather than weakening validation.
4. Verify the deployed bridge denies missing/wrong service keys and unknown source users. Confirm the original prospectsOS `/api/mcp` still requires its own OAuth audience and rejects a ContentOS token. Do not send real secrets to debugging or request-capture services.
5. Configure ContentOS's three `CONTENTOS_BRIDGE_*` settings and deploy the reviewed `ContentOS-aigrowth` changes through its normal process. Local build commands are `pnpm build`; existing launch command is `pnpm start` when self-hosting. Deployment provider/account selection is intentionally not invented here.
6. Reconnect or refresh the existing ContentOS MCP client's tool list. The mapped user should see **20 tools**; without valid bridge configuration or for another user, the 13 ContentOS tools remain. Listing tools does not probe backend health, so also call `prospectsos_get_dashboard_overview` to verify end-to-end configuration.
7. With an explicitly approved test lead, verify create, read, update, and note operations. Use a new UUID per logical write, then repeat that same tool with the same UUID and identical data. Confirm `replayed: true` without duplicate writes and inspect the existing prospectsOS audit records for the mapped local user and originating client attribution. These live write checks have not been run here.
8. Verify all original ContentOS tools still work with the existing OAuth client. Do not change the authorization server's audience fallback or issue prospectsOS-audience tokens to the ContentOS connection.

## Available tools

| Tool | Behavior |
|---|---|
| `prospectsos_get_dashboard_overview` | Read monthly metrics and alerts |
| `prospectsos_get_geography_overview` | Read geographic metrics |
| `prospectsos_list_leads` | Read filtered, paginated leads; at most 50 per page |
| `prospectsos_get_lead` | Read lead detail, notes, and history |
| `prospectsos_create_lead` | Create one lead with `operationId` |
| `prospectsos_update_lead` | Update one permitted field with `operationId` |
| `prospectsos_add_lead_note` | Add one note with `operationId` |

Original tools remain `list_connections`, `list_scripts`, `create_script`, `update_script`, `get_business_brief`, `search_content`, `get_content_detail`, `get_content_transcript`, `get_content_thumbnail`, `get_performance_overview`, and `get_script_context`.

## Trust boundary and failure behavior

- ContentOS authenticates its incoming OAuth token exactly as before, including issuer, its own audience, client ID, and local user allowlist. The bridge sends **only its dedicated service key and authenticated origin identifiers**, never the user's bearer token or browser cookies.
- prospectsOS accepts only the seven fixed actions and strictly revalidates the registered authoritative schemas. It calls the existing `registerMcpTools` callbacks: validation, domain writes, operation reservations, and audit remain prospectsOS-owned. No caller-selected URL, project, actor, arbitrary action, or SQL is supported.
- The dedicated credential entrusts the ContentOS server with these seven actions for the single configured mapping. A compromised credential holder could assert that allowed source user and client attribution; this is service-to-service trust, not independent end-user token verification by prospectsOS. Revoke the key immediately if compromised. TLS and secret storage are required.
- Audit and operation `user_id` values use the verified **local prospectsOS** Auth UUID to satisfy existing foreign keys. `client_id` is `contentos:<source-user-UUID>:<original-client-id>`, preserving the original identifier and separating ordinary cross-application client IDs. Reserve this prefix for the bridge; do not provision direct OAuth client identifiers with this synthetic prefix. Native public OAuth client IDs remain unchanged.
- Requests are capped at 32 KiB of encoded JSON; responses at 2 MiB. Input streams and target-user lookups each have a five-second deadline. Handler execution has a fifteen-second response deadline; the route declares a thirty-second maximum and ContentOS uses a thirty-second fetch timeout. Redirects, URL credentials, query strings, fragments, and nonstandard production ports are rejected.
- There are no automatic bridge retries. A timeout, backend tool error, malformed response, or failed audit returns an MCP error, never a synthetic success. Backend exception details are not relayed or logged by the bridge. Errors intentionally do not reveal whether a write committed.

### Idempotency limitations to preserve

The existing reservation key is `(local user_id, namespaced client_id, operationId)`. Operation IDs are **not payload-bound or tool-bound** in the current database lookup. Use a distinct UUID for each logical write across all three write tools, and preserve the same original client, tool, UUID, and data when checking/replaying it. Never reuse a completed UUID for different arguments.

A response deadline does not cancel or roll back an already-started database operation. The existing write, reservation completion, and audit steps are not one transaction. After any uncertain or failed response, inspect lead state before any new logical write; do not automatically generate another operation ID. Pending/failed reservations are not automatically restarted. These existing semantics are deliberately not replaced by a new database design in this integration.

## Local development and rollback

HTTP is allowed only when **both** applications run with `NODE_ENV=development` and `CONTENTOS_BRIDGE_ALLOW_LOCAL_HTTP=true` is set in each application, and the configured backend hostname is exactly `localhost`, `127.0.0.1`, or `[::1]`. Use the same URL/path/port in both variables. All other HTTP hosts remain rejected; production ignores this flag. Use synthetic credentials and test identities with a test backend, not copied production environment files.

To disable, remove the bridge key on prospectsOS (route returns 503) and remove the bridge configuration on ContentOS (namespaced tools disappear on the next tool-list session). Rotate by disabling first, replacing the dedicated key on both servers, and rechecking one read. This may cause temporary unavailability rather than accepting two credentials.

Code rollback boundary: ContentOS `prospects.ts`, `prospects-contract.ts`, their test, and the two registration lines in `server.ts`; prospectsOS `contentos-bridge.ts`, its test and service route, the exact proxy exemption, and the registrar interface adaptation in `tools.ts`. Preserve unrelated modernization changes and all existing domain/OAuth implementations.

## Local verification

Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` in each authorized checkout. `prospects.test.ts` exercises real ContentOS MCP SDK registration/calls with a mocked backend and all original tool handlers. `contentos-bridge.test.ts` runs the exported route and authoritative prospectsOS handlers with mocked repository/Auth boundaries. prospectsOS `auth.test.ts` verifies locally signed JWTs against the unchanged audience/issuer checks. These tests do not prove live database state, deployment proxy behavior, or actual cross-service connectivity.

References: [MCP SDK v2 HTTP](https://ts.sdk.modelcontextprotocol.io/v2/serving/http), [Supabase OAuth server token security](https://supabase.com/docs/guides/auth/oauth-server/token-security), [Supabase Auth getUserById](https://supabase.com/docs/reference/javascript/auth-admin-getuserbyid).
