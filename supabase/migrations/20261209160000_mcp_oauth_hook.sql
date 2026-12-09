-- MCP OAuth Server: bind OAuth access tokens to the exact MCP resource URL.
-- The application validates aud == MCP_SERVER_URL; Auth calls this hook for
-- every token issuance, so tokens without a client_id keep their claims intact.

create table public.mcp_settings (
  id boolean primary key default true check (id),
  server_url text not null check (server_url ~ '^https://[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?/mcp$')
);

revoke all on public.mcp_settings from public, anon, authenticated;
grant select on public.mcp_settings to supabase_auth_admin;

create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  claims jsonb;
  client_id text;
  server_url text;
begin
  claims := event->'claims';
  client_id := coalesce(event->>'client_id', claims->>'client_id');

  if client_id is not null and client_id <> '' then
    select s.server_url into server_url
    from public.mcp_settings s
    where s.id;

    if server_url is not null then
      claims := jsonb_set(claims, '{aud}', to_jsonb(server_url), true);
    end if;
  end if;

  return jsonb_build_object('claims', claims);
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
