-- Existing rows were produced by the legacy app, but their exact client identity
-- is unknown. They cannot safely reuse a refresh token until reauthorized.
alter table public.workspace_connections
  add column app_source text not null default 'legacy' check (app_source in ('legacy', 'workspace')),
  add column app_fingerprint text check (app_fingerprint is null or app_fingerprint ~ '^[0-9a-f]{64}$');

drop function public.upsert_workspace_connection(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[]);

create function public.upsert_workspace_connection_v2(
  p_workspace_id uuid, p_owner_id uuid, p_platform text, p_external_id text,
  p_username text, p_display_name text, p_access_token text, p_refresh_token text,
  p_token_expires_at timestamptz, p_refresh_expires_at timestamptz, p_scopes text[],
  p_app_source text, p_app_fingerprint text
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare result_id uuid;
begin
  if p_app_source is null or p_app_source not in ('legacy', 'workspace') or
     p_app_fingerprint is null or p_app_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid app provenance';
  end if;

  if p_platform = 'youtube' and p_refresh_token is null then
    update public.workspace_connections as c set
      account_username = p_username, display_name = p_display_name,
      access_token_encrypted = p_access_token, token_expires_at = p_token_expires_at,
      scopes = p_scopes, updated_at = now()
    where c.workspace_id = p_workspace_id and c.platform = p_platform
      and c.account_external_id = p_external_id and c.status = 'active'
      and c.refresh_token_encrypted is not null
      and c.app_source = p_app_source and c.app_fingerprint = p_app_fingerprint
      and exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.owner_id = p_owner_id)
    returning c.id into result_id;
    return result_id;
  end if;

  insert into public.workspace_connections as c (
    workspace_id, platform, account_external_id, account_username, display_name,
    access_token_encrypted, refresh_token_encrypted, token_expires_at,
    refresh_token_expires_at, scopes, status, app_source, app_fingerprint
  )
  select p_workspace_id, p_platform, p_external_id, p_username, p_display_name,
    p_access_token, p_refresh_token, p_token_expires_at, p_refresh_expires_at,
    p_scopes, 'active', p_app_source, p_app_fingerprint
  from public.workspaces w where w.id = p_workspace_id and w.owner_id = p_owner_id
  on conflict (workspace_id, platform, account_external_id) do update set
    account_username = excluded.account_username,
    display_name = excluded.display_name,
    access_token_encrypted = excluded.access_token_encrypted,
    refresh_token_encrypted = case
      when c.status = 'active' and c.app_source = excluded.app_source
        and c.app_fingerprint = excluded.app_fingerprint
      then coalesce(excluded.refresh_token_encrypted, c.refresh_token_encrypted)
      else excluded.refresh_token_encrypted end,
    token_expires_at = excluded.token_expires_at,
    refresh_token_expires_at = case
      when excluded.refresh_token_encrypted is null and c.status = 'active'
        and c.app_source = excluded.app_source and c.app_fingerprint = excluded.app_fingerprint
      then coalesce(excluded.refresh_token_expires_at, c.refresh_token_expires_at)
      else excluded.refresh_token_expires_at end,
    scopes = excluded.scopes, status = 'active', updated_at = now(),
    app_source = excluded.app_source, app_fingerprint = excluded.app_fingerprint
  returning c.id into result_id;
  return result_id;
end;
$$;
revoke all on function public.upsert_workspace_connection_v2(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[], text, text) from public, anon, authenticated;
grant execute on function public.upsert_workspace_connection_v2(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[], text, text) to service_role;
