#!/bin/sh
# Disposable local PostgreSQL only. No host ports, no real Supabase connection.
set -eu
cd "$(dirname "$0")/.."
id=$(docker run -d --rm --network none -e POSTGRES_PASSWORD=local-test-only pgvector/pgvector:pg18)
sql=$(mktemp)
trap 'rm -f "$sql"; docker rm -f "$id" >/dev/null 2>&1 || true' EXIT HUP INT TERM
# Wait once for initialization, then fail closed if it is still not ready.
sleep 3
docker exec "$id" pg_isready -U postgres >/dev/null
docker exec -i "$id" psql -U postgres -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid(), auth.jwt() to authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid, bucket_id text);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
SQL
python3 deploy/bootstrap-fresh.py > "$sql"
docker exec -i "$id" psql -U postgres -v ON_ERROR_STOP=1 < "$sql" >/dev/null
docker exec -i "$id" psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
do $$
begin
  if exists (select 1 from unnest(array['SELECT','INSERT','UPDATE','DELETE']) privilege
             where not has_table_privilege('service_role','public.content_items', privilege))
    or not has_table_privilege('service_role','public.latest_content_metric_snapshots','SELECT')
    or has_table_privilege('anon','public.content_items','SELECT')
    or has_table_privilege('anon','public.workspaces','SELECT')
    or not (select relrowsecurity from pg_class where oid='public.content_items'::regclass)
  then raise exception 'unexpected legacy grants or RLS'; end if;
end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into public.workspaces(owner_id,name) values
 ('00000000-0000-0000-0000-000000000001','Owner 1'),
 ('00000000-0000-0000-0000-000000000002','Owner 2');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin
  if (select count(*) from public.workspaces) != 1 then raise exception 'workspace RLS failed'; end if;
end $$;
reset role;
set role service_role;
select count(*) from public.content_items;
select count(*) from public.latest_content_metric_snapshots;
reset role;
SQL
# Re-running must fail before altering an existing public schema.
if docker exec -i "$id" psql -U postgres -v ON_ERROR_STOP=1 < "$sql" >/dev/null 2>&1; then
  echo "FRESH ONLY guard failed" >&2
  exit 1
fi
echo "Fresh bootstrap, grants, workspace RLS and re-run guard passed."
