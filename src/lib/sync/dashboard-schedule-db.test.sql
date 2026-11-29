\set ON_ERROR_STOP on
do $$
begin
  if not exists (select 1 from public.dashboard_sync_schedule where enabled and local_time = '06:00'
    and time_zone = 'America/Argentina/Buenos_Aires' and updated_at = '-infinity') then raise exception 'wrong default'; end if;
  if public.dashboard_sync_due('2025-01-01 08:59Z', '-infinity', '06:00', 'America/Argentina/Buenos_Aires') then raise exception 'early'; end if;
  if not public.dashboard_sync_due('2025-01-01 09:00Z', '-infinity', '06:00', 'America/Argentina/Buenos_Aires') then raise exception 'local due'; end if;
  if public.dashboard_sync_due('2025-01-01 11:00Z', '-infinity', '06:00', 'America/Argentina/Buenos_Aires') then raise exception 'expired'; end if;
  if public.dashboard_sync_due('2025-01-01 09:10Z', '2025-01-01 08:59Z', '06:00', 'America/Argentina/Buenos_Aires') then raise exception 'updated today'; end if;
  if not public.dashboard_sync_due('2025-01-02 09:00Z', '2025-01-01 08:59Z', '06:00', 'America/Argentina/Buenos_Aires') then raise exception 'not active next day'; end if;
  if not public.dashboard_sync_due('2025-03-09 07:00Z', '-infinity', '02:30', 'America/New_York') then raise exception 'spring gap'; end if;
  if not public.dashboard_sync_due('2025-11-02 05:30Z', '-infinity', '01:30', 'America/New_York')
     or not public.dashboard_sync_due('2025-11-02 06:30Z', '-infinity', '01:30', 'America/New_York') then raise exception 'fall repeat'; end if;
  if public.dashboard_sync_due('2025-01-02 00:01Z', '-infinity', '23:59', 'UTC') then raise exception 'cross-day catchup'; end if;
  if has_table_privilege('anon', 'public.dashboard_sync_schedule', 'select')
     or has_table_privilege('authenticated', 'public.dashboard_sync_claims', 'insert')
     or has_function_privilege('anon', 'public.claim_dashboard_sync()', 'execute')
     or has_function_privilege('authenticated', 'public.dashboard_sync_eligible()', 'execute') then raise exception 'exposed'; end if;
end $$;

set role service_role;
select public.update_dashboard_sync_schedule(true, '06:00', 'America/Argentina/Buenos_Aires');
do $$ begin
  if not exists (select 1 from public.dashboard_sync_schedule where updated_at = '-infinity') then raise exception 'noop reset date'; end if;
end $$;
reset role;

-- Make the actual current local minute eligible, without waiting for a clock.
update public.dashboard_sync_schedule
set enabled = true, time_zone = 'UTC', local_time = (now() at time zone 'UTC')::time, updated_at = '-infinity';
set role service_role;
do $$ begin
  if not public.dashboard_sync_eligible() then raise exception 'precheck rejected eligible'; end if;
  if not public.claim_dashboard_sync() then raise exception 'first claim rejected'; end if;
  if public.dashboard_sync_eligible() then raise exception 'precheck accepted replay'; end if;
  if public.claim_dashboard_sync() then raise exception 'replay accepted'; end if;
  perform public.update_dashboard_sync_schedule(false, '06:00', 'America/Argentina/Buenos_Aires');
  if public.dashboard_sync_eligible() then raise exception 'precheck ignored pause'; end if;
  if public.claim_dashboard_sync() then raise exception 'pause ignored'; end if;
end $$;
reset role;
