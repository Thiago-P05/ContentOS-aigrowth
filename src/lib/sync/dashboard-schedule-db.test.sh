#!/bin/sh
# Run only against a disposable isolated postgres container, never a configured DB.
set -eu
runuser -u postgres -- /usr/lib/postgresql/15/bin/initdb -D /tmp/scheduler-pg -A trust >/dev/null
runuser -u postgres -- /usr/lib/postgresql/15/bin/pg_ctl -D /tmp/scheduler-pg -o "-k /tmp -h ''" -l /tmp/scheduler-pg.log start >/dev/null
trap 'runuser -u postgres -- /usr/lib/postgresql/15/bin/pg_ctl -D /tmp/scheduler-pg -m immediate stop >/dev/null' EXIT
export PGHOST=/tmp PGUSER=postgres PGDATABASE=postgres
psql -v ON_ERROR_STOP=1 -c 'create role anon; create role authenticated; create role service_role bypassrls;'
psql -v ON_ERROR_STOP=1 -f /work/supabase/migrations/20261129033334_dashboard_schedule.sql
psql -v ON_ERROR_STOP=1 -f /work/src/lib/sync/dashboard-schedule-db.test.sql
# Race two distinct sessions against an empty durable claim table.
psql -v ON_ERROR_STOP=1 -c "delete from public.dashboard_sync_claims; update public.dashboard_sync_schedule set enabled=true, time_zone='UTC', local_time=(now() at time zone 'UTC')::time, updated_at='-infinity';"
psql -At -v ON_ERROR_STOP=1 -c 'set role service_role; select public.claim_dashboard_sync();' > /tmp/claim1 &
p1=$!
psql -At -v ON_ERROR_STOP=1 -c 'set role service_role; select public.claim_dashboard_sync();' > /tmp/claim2 &
p2=$!
wait "$p1"; wait "$p2"
test "$(cat /tmp/claim1 /tmp/claim2 | grep -c '^t$')" = 1
test "$(cat /tmp/claim1 /tmp/claim2 | grep -c '^f$')" = 1
echo "SQL scheduler assertions and two-session race passed"
