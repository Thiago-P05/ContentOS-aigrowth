-- A single legacy dashboard, not a workspace setting.
create table public.dashboard_sync_schedule (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  local_time time without time zone not null default '06:00',
  time_zone text not null default 'America/Argentina/Buenos_Aires',
  updated_at timestamptz not null default now()
);

create table public.dashboard_sync_claims (
  local_date date primary key,
  claimed_at timestamptz not null default now()
);

alter table public.dashboard_sync_schedule enable row level security;
alter table public.dashboard_sync_claims enable row level security;
revoke all on public.dashboard_sync_schedule, public.dashboard_sync_claims from public, anon, authenticated, service_role;
grant select on public.dashboard_sync_schedule to service_role;
grant update (enabled, local_time, time_zone, updated_at) on public.dashboard_sync_schedule to service_role;
grant insert (local_date), select (local_date) on public.dashboard_sync_claims to service_role;

-- A new installation gets the default immediately, without treating the
-- migration itself as an owner configuration change.
insert into public.dashboard_sync_schedule (id, updated_at) values (true, '-infinity');

create function public.update_dashboard_sync_schedule(p_enabled boolean, p_time text, p_time_zone text)
returns void language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if p_enabled is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or p_time_zone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_time_zone) then
    raise exception 'Invalid schedule' using errcode = '22023';
  end if;
  update public.dashboard_sync_schedule
     set enabled = p_enabled, local_time = p_time::time, time_zone = p_time_zone,
         updated_at = case when (enabled, local_time, time_zone) is distinct from
           (p_enabled, p_time::time, p_time_zone) then now() else updated_at end
   where id = true;
  if not found then raise exception 'Schedule unavailable'; end if;
end;
$$;

-- Encapsulated wall-clock rule, also testable at DST transitions.
create function public.dashboard_sync_due(p_now timestamptz, p_updated_at timestamptz, p_time time, p_zone text)
returns boolean language sql stable security invoker set search_path = pg_catalog, public as $$
  select (p_updated_at at time zone p_zone)::date < (p_now at time zone p_zone)::date
     and (p_now at time zone p_zone) >= (p_now at time zone p_zone)::date + p_time
     and (p_now at time zone p_zone) < (p_now at time zone p_zone)::date + p_time + interval '120 minutes';
$$;
revoke all on function public.dashboard_sync_due(timestamptz, timestamptz, time, text) from public, anon, authenticated, service_role;
grant execute on function public.dashboard_sync_due(timestamptz, timestamptz, time, text) to service_role;

-- Advisory precheck only: claim_dashboard_sync rechecks under the row lock.
create function public.dashboard_sync_eligible()
returns boolean language plpgsql stable security invoker set search_path = pg_catalog, public as $$
declare
  schedule public.dashboard_sync_schedule%rowtype;
begin
  select * into strict schedule from public.dashboard_sync_schedule where id = true;
  return schedule.enabled
    and public.dashboard_sync_due(now(), schedule.updated_at, schedule.local_time, schedule.time_zone)
    and not exists (
      select 1 from public.dashboard_sync_claims
      where local_date = (now() at time zone schedule.time_zone)::date
    );
end;
$$;
revoke all on function public.dashboard_sync_eligible() from public, anon, authenticated, service_role;
grant execute on function public.dashboard_sync_eligible() to service_role;

-- The row lock serializes ticks with configuration updates. The primary key
-- keeps claims durable across retries, replicas and repeated DST wall times.
-- A changed configuration takes effect the next local day. A tick may claim
-- during the first 120 wall-clock minutes after the configured time, never
-- on the following local date; this also covers a one-hour spring DST gap.
create function public.claim_dashboard_sync()
returns boolean language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  schedule public.dashboard_sync_schedule%rowtype;
  local_now timestamp;
  claimed date;
begin
  select * into strict schedule from public.dashboard_sync_schedule where id = true for update;
  if not schedule.enabled then return false; end if;
  local_now := now() at time zone schedule.time_zone;
  if not public.dashboard_sync_due(now(), schedule.updated_at, schedule.local_time, schedule.time_zone) then
    return false;
  end if;
  insert into public.dashboard_sync_claims(local_date) values (local_now::date)
    on conflict (local_date) do nothing returning local_date into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.update_dashboard_sync_schedule(boolean, text, text) from public, anon, authenticated, service_role;
revoke all on function public.claim_dashboard_sync() from public, anon, authenticated, service_role;
grant execute on function public.update_dashboard_sync_schedule(boolean, text, text) to service_role;
grant execute on function public.claim_dashboard_sync() to service_role;
