create table if not exists public.sync_execution_locks (
  lock_key text primary key,
  owner_id uuid not null,
  locked_until timestamptz not null,
  updated_at timestamptz not null default timezone('utc', now()),
  check (lock_key = 'global')
);

alter table public.sync_execution_locks enable row level security;
revoke all on table public.sync_execution_locks from anon, authenticated;

create or replace function public.acquire_sync_execution_lock(
  p_owner_id uuid,
  p_lease_seconds integer default 900
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  acquired boolean;
begin
  if p_lease_seconds < 60 or p_lease_seconds > 3600 then
    raise exception 'p_lease_seconds must be between 60 and 3600';
  end if;

  insert into public.sync_execution_locks (lock_key, owner_id, locked_until, updated_at)
  values (
    'global',
    p_owner_id,
    timezone('utc', now()) + make_interval(secs => p_lease_seconds),
    timezone('utc', now())
  )
  on conflict (lock_key) do update
  set
    owner_id = excluded.owner_id,
    locked_until = excluded.locked_until,
    updated_at = excluded.updated_at
  where public.sync_execution_locks.locked_until <= timezone('utc', now())
  returning true into acquired;

  return coalesce(acquired, false);
end;
$$;

create or replace function public.release_sync_execution_lock(p_owner_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.sync_execution_locks
  where lock_key = 'global' and owner_id = p_owner_id;

  return found;
end;
$$;

revoke all on function public.acquire_sync_execution_lock(uuid, integer) from public;
revoke all on function public.release_sync_execution_lock(uuid) from public;
revoke all on function public.acquire_sync_execution_lock(uuid, integer) from anon, authenticated;
revoke all on function public.release_sync_execution_lock(uuid) from anon, authenticated;
grant execute on function public.acquire_sync_execution_lock(uuid, integer) to service_role;
grant execute on function public.release_sync_execution_lock(uuid) to service_role;
