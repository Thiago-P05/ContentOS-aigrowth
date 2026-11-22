create table public.workspace_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  platform text not null check (platform in ('instagram', 'tiktok', 'youtube')),
  account_external_id text not null check (length(account_external_id) > 0),
  account_username text,
  display_name text,
  status text not null default 'active' check (status in ('active', 'disconnected')),
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, account_external_id)
);

alter table public.workspace_connections enable row level security;
revoke all on public.workspace_connections from public, anon, authenticated, service_role;
grant select, insert, update on public.workspace_connections to service_role;

-- SECURITY INVOKER: only the backend service role can call it. The owner check
-- is repeated in SQL, and conflict handling preserves refresh tokens atomically
-- only while the existing row is active.
create function public.upsert_workspace_connection(
  p_workspace_id uuid, p_owner_id uuid, p_platform text, p_external_id text,
  p_username text, p_display_name text, p_access_token text, p_refresh_token text,
  p_token_expires_at timestamptz, p_refresh_expires_at timestamptz, p_scopes text[]
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare result_id uuid;
begin
  -- Google may omit a refresh token on reauthorization. Only an already-active
  -- matching row with a refresh token may be renewed without receiving one.
  -- Use a single conditional UPDATE so disconnect/delete races cannot create
  -- or reactivate a connection without usable long-lived credentials.
  if p_platform = 'youtube' and p_refresh_token is null then
    update public.workspace_connections as c set
      account_username = p_username, display_name = p_display_name,
      access_token_encrypted = p_access_token, token_expires_at = p_token_expires_at,
      scopes = p_scopes, updated_at = now()
    where c.workspace_id = p_workspace_id and c.platform = p_platform
      and c.account_external_id = p_external_id and c.status = 'active'
      and c.refresh_token_encrypted is not null
      and exists (select 1 from public.workspaces w
        where w.id = p_workspace_id and w.owner_id = p_owner_id)
    returning c.id into result_id;
    return result_id;
  end if;

  insert into public.workspace_connections as current_connection (
    workspace_id, platform, account_external_id, account_username, display_name,
    access_token_encrypted, refresh_token_encrypted, token_expires_at,
    refresh_token_expires_at, scopes, status
  )
  select p_workspace_id, p_platform, p_external_id, p_username, p_display_name,
    p_access_token, p_refresh_token, p_token_expires_at, p_refresh_expires_at,
    p_scopes, 'active'
  from public.workspaces w where w.id = p_workspace_id and w.owner_id = p_owner_id
  on conflict (workspace_id, platform, account_external_id) do update set
    account_username = excluded.account_username,
    display_name = excluded.display_name,
    access_token_encrypted = excluded.access_token_encrypted,
    refresh_token_encrypted = case when current_connection.status = 'active'
      then coalesce(excluded.refresh_token_encrypted, current_connection.refresh_token_encrypted)
      else excluded.refresh_token_encrypted end,
    token_expires_at = excluded.token_expires_at,
    refresh_token_expires_at = case
      when excluded.refresh_token_encrypted is null and current_connection.status = 'active'
        then coalesce(excluded.refresh_token_expires_at, current_connection.refresh_token_expires_at)
      else excluded.refresh_token_expires_at end,
    scopes = excluded.scopes,
    status = 'active',
    updated_at = now()
  returning current_connection.id into result_id;
  return result_id;
end;
$$;
revoke all on function public.upsert_workspace_connection(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[]) from public, anon, authenticated;
grant execute on function public.upsert_workspace_connection(uuid, uuid, text, text, text, text, text, text, timestamptz, timestamptz, text[]) to service_role;
