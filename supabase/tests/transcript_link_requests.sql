-- Isolated SQL tests for migration 20261213120000_transcript_link_requests.sql
--
-- Run against a LOCAL throwaway database with the migrations already applied:
--   psql -v ON_ERROR_STOP=1 -d <local_db> -f supabase/tests/transcript_link_requests.sql
--
-- The script never touches remote resources. All fixtures are created inside a
-- single transaction and rolled back, even on success. It expects the Supabase
-- roles anon, authenticated, and service_role plus the base tables created by
-- the earlier migrations. Run it as a local superuser (for example postgres)
-- because one block switches to service_role to exercise the real grants.

begin;
set local timezone = 'UTC';
set local statement_timeout = '60s';

drop table if exists pg_temp.test_state;
create temp table test_state (
  name text primary key,
  id uuid not null
) on commit drop;

create or replace function pg_temp.assert_true(p_ok boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if coalesce(p_ok, false) is not true then
    raise exception 'ASSERTION FAILED: %', p_message;
  end if;
end;
$$;

create or replace function pg_temp.expect_error(p_sql text, p_expected text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(p_expected in sqlerrm) = 0 then
      raise exception 'ASSERTION FAILED: expected error containing %, got: %',
        p_expected, sqlerrm;
    end if;
    return;
  end;

  raise exception 'ASSERTION FAILED: expected error containing % but statement succeeded',
    p_expected;
end;
$$;

create or replace function pg_temp.state(p_name text)
returns uuid
language plpgsql
stable
as $$
declare
  v_id uuid;
begin
  select id
  into strict v_id
  from pg_temp.test_state
  where name = p_name;

  return v_id;
end;
$$;

create or replace function pg_temp.make_connection(
  p_platform text,
  p_status text default 'active'
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into public.platform_connections (
    platform,
    account_external_id,
    access_token_encrypted,
    status
  ) values (
    p_platform,
    'test-' || gen_random_uuid()::text,
    'encrypted-test-token',
    p_status
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function pg_temp.make_item(
  p_platform text,
  p_connection_id uuid,
  p_transcription_status text default 'pending'
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into public.content_items (
    platform,
    external_id,
    published_at,
    connection_id,
    transcription_status
  ) values (
    p_platform,
    'test-' || gen_random_uuid()::text,
    timezone('utc', now()),
    p_connection_id,
    p_transcription_status
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function pg_temp.add_transcript(
  p_item_id uuid,
  p_content text,
  p_language text default 'es',
  p_model text default 'test/model',
  p_raw_payload jsonb default '{}'::jsonb
)
returns void
language sql
as $$
  insert into public.content_text_assets (
    content_item_id,
    source_type,
    content,
    language,
    raw_payload
  ) values (
    p_item_id,
    'transcript',
    p_content,
    p_language,
    coalesce(p_raw_payload, '{}'::jsonb) || jsonb_build_object('model', p_model)
  );
$$;

-- ---------------------------------------------------------------------------
-- 1. Contract shape, security options, and privileges.
-- ---------------------------------------------------------------------------
do $$
declare
  v_request_columns text[];
  v_request_types text[];
  v_link_columns text[];
  v_link_types text[];
  v_base_columns text[];
  v_base_types text[];
  v_view_columns text[];
  v_view_types text[];
  v_reloptions text;
  v_relkind "char";
  v_prosecdef boolean;
  v_proconfig text[];
begin
  select
    array_agg(column_name::text order by ordinal_position),
    array_agg(udt_name::text order by ordinal_position)
  into v_request_columns, v_request_types
  from information_schema.columns
  where table_schema = 'public' and table_name = 'transcript_link_requests';

  perform pg_temp.assert_true(
    v_request_columns = array[
      'id', 'owner_id', 'client_id', 'source_id', 'target_id',
      'action', 'status', 'reason', 'created_at', 'decided_at'
    ],
    'transcript_link_requests has the contracted columns in order'
  );

  perform pg_temp.assert_true(
    v_request_types = array[
      'uuid', 'uuid', 'text', 'uuid', 'uuid',
      'text', 'text', 'text', 'timestamptz', 'timestamptz'
    ],
    'transcript_link_requests has the contracted column types'
  );

  select
    array_agg(column_name::text order by ordinal_position),
    array_agg(udt_name::text order by ordinal_position)
  into v_link_columns, v_link_types
  from information_schema.columns
  where table_schema = 'public' and table_name = 'transcript_links';

  perform pg_temp.assert_true(
    v_link_columns = array['target_id', 'source_id', 'owner_id', 'created_at', 'request_id'],
    'transcript_links has the contracted columns in order'
  );

  perform pg_temp.assert_true(
    v_link_types = array['uuid', 'uuid', 'uuid', 'timestamptz', 'uuid'],
    'transcript_links has the contracted column types'
  );

  select
    array_agg(column_name::text order by ordinal_position),
    array_agg(udt_name::text order by ordinal_position)
  into v_base_columns, v_base_types
  from information_schema.columns
  where table_schema = 'public' and table_name = 'content_text_assets';

  select
    array_agg(column_name::text order by ordinal_position),
    array_agg(udt_name::text order by ordinal_position)
  into v_view_columns, v_view_types
  from information_schema.columns
  where table_schema = 'public' and table_name = 'effective_content_text_assets';

  perform pg_temp.assert_true(
    v_view_columns = v_base_columns,
    'effective_content_text_assets has the same columns as content_text_assets'
  );
  perform pg_temp.assert_true(
    v_view_types = v_base_types,
    'effective_content_text_assets has the same column types as content_text_assets'
  );

  select relkind
  into v_relkind
  from pg_class
  where oid = 'public.effective_content_text_assets'::regclass;

  perform pg_temp.assert_true(v_relkind = 'v', 'effective assets is a view');

  select coalesce(array_to_string(reloptions, ','), '')
  into v_reloptions
  from pg_class
  where oid = 'public.effective_content_text_assets'::regclass;

  perform pg_temp.assert_true(
    position('security_invoker=true' in v_reloptions) > 0,
    'effective assets is a security_invoker view'
  );

  select prosecdef
  into v_prosecdef
  from pg_proc
  where oid = 'public.propose_transcript_link(uuid,text,uuid,uuid,text,text)'::regprocedure;

  perform pg_temp.assert_true(v_prosecdef is false, 'propose_transcript_link is security invoker');

  select proconfig
  into v_proconfig
  from pg_proc
  where oid = 'public.propose_transcript_link(uuid,text,uuid,uuid,text,text)'::regprocedure;

  perform pg_temp.assert_true(
    v_proconfig is not null and array_to_string(v_proconfig, ',') like '%search_path=%',
    'propose_transcript_link pins search_path'
  );

  select prosecdef
  into v_prosecdef
  from pg_proc
  where oid = 'public.decide_transcript_link(uuid,uuid,boolean)'::regprocedure;

  perform pg_temp.assert_true(v_prosecdef is false, 'decide_transcript_link is security invoker');

  select proconfig
  into v_proconfig
  from pg_proc
  where oid = 'public.decide_transcript_link(uuid,uuid,boolean)'::regprocedure;

  perform pg_temp.assert_true(
    v_proconfig is not null and array_to_string(v_proconfig, ',') like '%search_path=%',
    'decide_transcript_link pins search_path'
  );

  perform pg_temp.assert_true(
    (select relrowsecurity from pg_class where oid = 'public.transcript_link_requests'::regclass),
    'transcript_link_requests has RLS enabled'
  );
  perform pg_temp.assert_true(
    (select relrowsecurity from pg_class where oid = 'public.transcript_links'::regclass),
    'transcript_links has RLS enabled'
  );

  perform pg_temp.assert_true(
    not has_table_privilege('anon', 'public.transcript_link_requests', 'SELECT')
    and not has_table_privilege('authenticated', 'public.transcript_link_requests', 'SELECT')
    and not has_table_privilege('anon', 'public.transcript_links', 'SELECT')
    and not has_table_privilege('authenticated', 'public.transcript_links', 'SELECT'),
    'anon and authenticated cannot read the link tables'
  );

  perform pg_temp.assert_true(
    not exists (
      select 1
      from information_schema.role_table_grants
      where table_schema = 'public'
        and table_name in (
          'transcript_link_requests',
          'transcript_links',
          'effective_content_text_assets'
        )
        and grantee in ('anon', 'authenticated', 'PUBLIC')
    ),
    'anon and authenticated have no grants on any transcript-link object'
  );

  perform pg_temp.assert_true(
    not exists (
      select 1
      from information_schema.column_privileges
      where table_schema = 'public'
        and table_name in (
          'transcript_link_requests',
          'transcript_links',
          'effective_content_text_assets'
        )
        and grantee in ('anon', 'authenticated', 'PUBLIC')
    ),
    'anon and authenticated have no column grants on any transcript-link object'
  );

  perform pg_temp.assert_true(
    has_table_privilege('service_role', 'public.transcript_link_requests', 'SELECT')
    and has_table_privilege('service_role', 'public.transcript_link_requests', 'INSERT')
    and has_table_privilege('service_role', 'public.transcript_link_requests', 'UPDATE')
    and has_table_privilege('service_role', 'public.transcript_links', 'SELECT')
    and has_table_privilege('service_role', 'public.transcript_links', 'INSERT')
    and has_table_privilege('service_role', 'public.transcript_links', 'UPDATE')
    and has_table_privilege('service_role', 'public.transcript_links', 'DELETE'),
    'service_role has the RPC write privileges'
  );

  perform pg_temp.assert_true(
    not has_table_privilege('anon', 'public.effective_content_text_assets', 'SELECT')
    and not has_table_privilege('authenticated', 'public.effective_content_text_assets', 'SELECT')
    and has_table_privilege('service_role', 'public.effective_content_text_assets', 'SELECT'),
    'effective view is service_role only'
  );

  perform pg_temp.assert_true(
    not has_function_privilege('anon', 'public.propose_transcript_link(uuid,text,uuid,uuid,text,text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.propose_transcript_link(uuid,text,uuid,uuid,text,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.decide_transcript_link(uuid,uuid,boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.decide_transcript_link(uuid,uuid,boolean)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.propose_transcript_link(uuid,text,uuid,uuid,text,text)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.decide_transcript_link(uuid,uuid,boolean)', 'EXECUTE'),
    'RPCs are service_role only'
  );

  perform pg_temp.assert_true(
    exists (
      select 1
      from pg_trigger
      where tgrelid = 'public.content_items'::regclass
        and tgname = 'block_linked_target_transcription'
        and not tgisinternal
    ),
    'content_items has the linked-target processing trigger'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Fixtures.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_conn_ig uuid;
  v_conn_yt uuid;
  v_conn_tt uuid;
  v_conn_yt_off uuid;
  v_conn_ig_off uuid;
  v_item uuid;
begin
  insert into pg_temp.test_state(name, id) values ('owner', v_owner);

  v_conn_ig := pg_temp.make_connection('instagram');
  v_conn_yt := pg_temp.make_connection('youtube');
  v_conn_tt := pg_temp.make_connection('tiktok');
  v_conn_yt_off := pg_temp.make_connection('youtube', 'disconnected');
  v_conn_ig_off := pg_temp.make_connection('instagram', 'error');

  insert into pg_temp.test_state(name, id) values
    ('conn_ig', v_conn_ig),
    ('conn_yt', v_conn_yt),
    ('conn_tt', v_conn_tt),
    ('conn_yt_off', v_conn_yt_off),
    ('conn_ig_off', v_conn_ig_off);

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'ready');
  insert into pg_temp.test_state(name, id) values ('source', v_item);
  perform pg_temp.add_transcript(
    v_item,
    'transcript fuente',
    'es',
    'vendor/source-model',
    '{"secret":"must-not-leak","provider":"openrouter"}'::jsonb
  );
  insert into public.content_text_assets (
    content_item_id, source_type, content, raw_payload
  ) values (
    v_item, 'platform_caption', 'caption fuente', '{"secret":"direct-caption-secret"}'::jsonb
  );

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('target', v_item);

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('target2', v_item);

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('revalidate_target', v_item);

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('reject_target', v_item);

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'ready');
  insert into pg_temp.test_state(name, id) values ('own_target', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript propio', 'es', 'vendor/own-model');

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'failed');
  insert into pg_temp.test_state(name, id) values ('no_transcript', v_item);

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'ready');
  insert into pg_temp.test_state(name, id) values ('empty_transcript', v_item);
  perform pg_temp.add_transcript(v_item, '   ', 'es', 'vendor/empty-model');

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'ready');
  insert into pg_temp.test_state(name, id) values ('same_platform_source', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript misma plataforma', 'es', 'vendor/same-model');

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'pending');
  insert into pg_temp.test_state(name, id) values ('same_platform_target', v_item);

  v_item := pg_temp.make_item('instagram', v_conn_ig_off, 'ready');
  insert into pg_temp.test_state(name, id) values ('inactive_source', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript conexion inactiva', 'es', 'vendor/off-model');

  v_item := pg_temp.make_item('youtube', v_conn_yt_off, 'pending');
  insert into pg_temp.test_state(name, id) values ('inactive_target', v_item);

  v_item := pg_temp.make_item('youtube', null, 'pending');
  insert into pg_temp.test_state(name, id) values ('no_connection_target', v_item);

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('chain_a', v_item);

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'ready');
  insert into pg_temp.test_state(name, id) values ('chain_b', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript chain b', 'es', 'vendor/chain-b');

  v_item := pg_temp.make_item('tiktok', v_conn_tt, 'ready');
  insert into pg_temp.test_state(name, id) values ('chain_c', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript chain c', 'es', 'vendor/chain-c');

  v_item := pg_temp.make_item('instagram', v_conn_ig, 'ready');
  insert into pg_temp.test_state(name, id) values ('transient_source', v_item);
  perform pg_temp.add_transcript(v_item, 'transcript transitorio', 'es', 'vendor/transient');

  v_item := pg_temp.make_item('youtube', v_conn_yt, 'pending');
  insert into pg_temp.test_state(name, id) values ('transient_target', v_item);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Invalid proposals.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target uuid := pg_temp.state('target');
begin
  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', v_source, v_source, 'link'
    ),
    'must differ'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', pg_temp.state('no_transcript'), v_target, 'link'
    ),
    'source has no direct non-empty transcript'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', pg_temp.state('empty_transcript'), v_target, 'link'
    ),
    'source has no direct non-empty transcript'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', v_source, pg_temp.state('own_target'), 'link'
    ),
    'target already has its own transcript'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid',
      pg_temp.state('same_platform_source'), pg_temp.state('same_platform_target'), 'link'
    ),
    'different platforms'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', pg_temp.state('inactive_source'), v_target, 'link'
    ),
    'source connection is not active'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', v_source, pg_temp.state('inactive_target'), 'link'
    ),
    'target connection is not active'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', v_source, pg_temp.state('no_connection_target'), 'link'
    ),
    'both items need an active legacy connection'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(null, %L, %L, %L, %L, null)',
      'agent-invalid', v_source, v_target, 'link'
    ),
    'owner is required'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, '  ', v_source, v_target, 'link'
    ),
    'client is required'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, null, %L, %L, null)',
      v_owner, 'agent-invalid', v_target, 'link'
    ),
    'source and target are required'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-invalid', v_source, v_target, 'move'
    ),
    'invalid action'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Reject flow, ownership, and replay.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target uuid := pg_temp.state('reject_target');
  v_request uuid;
  v_row public.transcript_link_requests%rowtype;
begin
  v_request := public.propose_transcript_link(
    v_owner, 'agent-reject', v_source, v_target, 'link', 'para rechazar'
  );

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', gen_random_uuid(), v_request),
    'not found'
  );

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(v_row.status = 'pending', 'wrong owner cannot decide');

  perform public.decide_transcript_link(v_owner, v_request, false);

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(
    v_row.status = 'rejected' and v_row.decided_at is not null,
    'rejection is persisted with decided_at'
  );
  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_target),
    'rejection creates no link'
  );

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, false)', v_owner, v_request),
    'not pending'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Happy path, effective projection, propagation, own-transcript shadowing.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target uuid := pg_temp.state('target');
  v_request uuid;
  v_row public.transcript_link_requests%rowtype;
  v_link public.transcript_links%rowtype;
  v_asset_id uuid;
  v_content text;
  v_language text;
  v_raw jsonb;
  v_created timestamptz;
  v_updated timestamptz;
  v_status text;
  v_source_raw jsonb;
begin
  v_request := public.propose_transcript_link(
    v_owner, 'agent-main', v_source, v_target, 'link', 'owner asked'
  );

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(v_row.status = 'pending', 'proposal starts pending');
  perform pg_temp.assert_true(v_row.decided_at is null, 'pending proposal has no decided_at');
  perform pg_temp.assert_true(v_row.owner_id = v_owner, 'proposal stores owner');
  perform pg_temp.assert_true(v_row.client_id = 'agent-main', 'proposal stores client');
  perform pg_temp.assert_true(v_row.source_id = v_source, 'proposal stores source');
  perform pg_temp.assert_true(v_row.target_id = v_target, 'proposal stores target');
  perform pg_temp.assert_true(v_row.action = 'link', 'proposal stores action');
  perform pg_temp.assert_true(v_row.reason = 'owner asked', 'proposal stores reason');
  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_target),
    'proposal creates no link'
  );
  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 0,
    'target has no effective transcript before approval'
  );

  perform public.decide_transcript_link(v_owner, v_request, true);

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(
    v_row.status = 'approved' and v_row.decided_at is not null,
    'approval is persisted with decided_at'
  );
  perform pg_temp.assert_true(
    v_row.created_at is not null and v_row.decided_at >= v_row.created_at,
    'approval timestamp is ordered after the proposal'
  );

  select * into strict v_link
  from public.transcript_links
  where target_id = v_target;

  perform pg_temp.assert_true(v_link.source_id = v_source, 'link stores source');
  perform pg_temp.assert_true(v_link.owner_id = v_owner, 'link stores owner');
  perform pg_temp.assert_true(v_link.request_id = v_request, 'link stores approval request');

  select id, content, language, raw_payload, created_at, updated_at
  into strict v_asset_id, v_content, v_language, v_raw, v_created, v_updated
  from public.effective_content_text_assets
  where content_item_id = v_target and source_type = 'transcript';

  perform pg_temp.assert_true(v_asset_id is not null, 'projected transcript has an id');
  perform pg_temp.assert_true(v_content = 'transcript fuente', 'projected transcript content');
  perform pg_temp.assert_true(v_language = 'es', 'projected transcript language');
  perform pg_temp.assert_true(
    v_raw = jsonb_build_object(
      'model', 'vendor/source-model',
      'linkedFromId', v_source::text,
      'linkedFromPlatform', 'instagram'
    ),
    'projected raw_payload only has model and link provenance'
  );
  perform pg_temp.assert_true(
    not jsonb_exists(v_raw, 'secret') and not jsonb_exists(v_raw, 'provider'),
    'projected raw_payload does not leak source secrets'
  );
  perform pg_temp.assert_true(v_created <= v_updated, 'projected timestamps are ordered');

  select transcription_status
  into strict v_status
  from public.content_items
  where id = v_target;

  perform pg_temp.assert_true(
    v_status = 'pending',
    'approval does not change the target persisted transcription status'
  );

  select raw_payload
  into strict v_source_raw
  from public.content_text_assets
  where content_item_id = v_source and source_type = 'transcript';

  perform pg_temp.assert_true(
    jsonb_exists(v_source_raw, 'secret'),
    'approval does not write to the source transcript'
  );

  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_source and source_type = 'platform_caption') = 1,
    'direct non-transcript assets still pass through the view'
  );
  perform pg_temp.assert_true(
    (select content from public.effective_content_text_assets
     where content_item_id = v_source and source_type = 'platform_caption') = 'caption fuente',
    'direct non-transcript content passes through unchanged'
  );
  perform pg_temp.assert_true(
    not jsonb_exists(
      (select raw_payload from public.effective_content_text_assets
       where content_item_id = v_source and source_type = 'platform_caption'),
      'secret'
    ),
    'direct view rows do not expose raw_payload secrets'
  );
  perform pg_temp.assert_true(
    (select raw_payload from public.effective_content_text_assets
     where content_item_id = v_source and source_type = 'platform_caption') = '{}'::jsonb,
    'direct view rows keep only the model allow-list'
  );

  -- Replay of an approved request is rejected, not applied twice.
  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', v_owner, v_request),
    'not pending'
  );
  perform pg_temp.assert_true(
    (select count(*) from public.transcript_links where target_id = v_target) = 1,
    'replay leaves exactly one link'
  );

  -- The sync claim path is blocked after approval.
  perform pg_temp.expect_error(
    format(
      'update public.content_items set transcription_status = %L where id = %L',
      'processing', v_target
    ),
    'approved link'
  );
  perform pg_temp.assert_true(
    (select transcription_status from public.content_items where id = v_target) = 'pending',
    'blocked claim leaves persisted status untouched'
  );

  -- An own transcript always wins over a link in the view.
  perform pg_temp.add_transcript(v_target, 'transcript propio del target', 'es', 'vendor/own');

  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 1,
    'own transcript suppresses the linked projection'
  );
  perform pg_temp.assert_true(
    (select content from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 'transcript propio del target',
    'own transcript content wins'
  );
  perform pg_temp.assert_true(
    not jsonb_exists(
      (select raw_payload from public.effective_content_text_assets
       where content_item_id = v_target and source_type = 'transcript'),
      'linkedFromId'
    ),
    'own transcript row is not a link projection'
  );

  delete from public.content_text_assets
  where content_item_id = v_target and source_type = 'transcript';

  perform pg_temp.assert_true(
    (select content from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 'transcript fuente',
    'deleting the own transcript restores the linked projection'
  );

  -- Source edits propagate without any write to the target.
  update public.content_text_assets
  set content = 'transcript actualizado',
      language = 'en',
      raw_payload = '{"model":"vendor/source-model-2","secret":"still-there"}'::jsonb
  where content_item_id = v_source and source_type = 'transcript';

  select content, language, raw_payload
  into strict v_content, v_language, v_raw
  from public.effective_content_text_assets
  where content_item_id = v_target and source_type = 'transcript';

  perform pg_temp.assert_true(v_content = 'transcript actualizado', 'source edits propagate');
  perform pg_temp.assert_true(v_language = 'en', 'source language edits propagate');
  perform pg_temp.assert_true(
    v_raw ->> 'model' = 'vendor/source-model-2',
    'source model edits propagate'
  );
  perform pg_temp.assert_true(
    not jsonb_exists(v_raw, 'secret'),
    'propagated projection never exposes secrets'
  );
  perform pg_temp.assert_true(
    (select raw_payload from public.effective_content_text_assets
     where content_item_id = v_source and source_type = 'transcript')
      = jsonb_build_object('model', 'vendor/source-model-2'),
    'direct transcript view payload keeps only the model allow-list'
  );
  perform pg_temp.assert_true(
    not jsonb_exists(
      (select raw_payload from public.effective_content_text_assets
       where content_item_id = v_source and source_type = 'transcript'),
      'secret'
    ),
    'direct transcript view payload does not leak secrets'
  );
  perform pg_temp.assert_true(
    (select transcription_status from public.content_items where id = v_target) = 'pending',
    'propagation leaves the target persisted status untouched'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Chains and cycles.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_a uuid := pg_temp.state('chain_a');
  v_b uuid := pg_temp.state('chain_b');
  v_c uuid := pg_temp.state('chain_c');
  v_request uuid;
begin
  v_request := public.propose_transcript_link(
    v_owner, 'agent-chain', v_b, v_a, 'link', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_a and source_id = v_b),
    'chain fixture link exists'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-chain', v_a, v_c, 'link'
    ),
    'chain not allowed'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-chain', v_c, v_b, 'link'
    ),
    'chain not allowed'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-chain', v_a, v_b, 'link'
    ),
    'chain not allowed'
  );

  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-chain', v_b, v_a, 'link'
    ),
    'already has a linked transcript'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Processing race and approval-time revalidation.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target2 uuid := pg_temp.state('target2');
  v_revalidate uuid := pg_temp.state('revalidate_target');
  v_request uuid;
  v_status text;
  v_row public.transcript_link_requests%rowtype;
begin
  update public.content_items
  set transcription_status = 'processing'
  where id = v_target2;

  -- Proposals stay queueable while a sync claims the target; approval is the
  -- point that rejects the in-progress claim.
  v_request := public.propose_transcript_link(
    v_owner, 'agent-race', v_source, v_target2, 'link', null
  );

  perform pg_temp.assert_true(
    exists (
      select 1 from public.transcript_link_requests
      where id = v_request and status = 'pending'
    ),
    'proposal is allowed while the target is processing'
  );

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', v_owner, v_request),
    'target transcription is in progress'
  );

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(v_row.status = 'pending', 'failed approval keeps request pending');
  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_target2),
    'failed approval creates no link'
  );
  select transcription_status into strict v_status
  from public.content_items where id = v_target2;
  perform pg_temp.assert_true(v_status = 'processing', 'processing status is untouched');

  update public.content_items
  set transcription_status = 'failed'
  where id = v_target2;

  perform public.decide_transcript_link(v_owner, v_request, true);

  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_target2),
    'approval succeeds after the processing claim finishes'
  );

  perform pg_temp.expect_error(
    format(
      'update public.content_items set transcription_status = %L where id = %L',
      'processing', v_target2
    ),
    'approved link'
  );
  select transcription_status into strict v_status
  from public.content_items where id = v_target2;
  perform pg_temp.assert_true(v_status = 'failed', 'post-link claim cannot change the target');

  -- Revalidate an own transcript that appeared after the proposal.
  v_request := public.propose_transcript_link(
    v_owner, 'agent-revalidate', v_source, v_revalidate, 'link', null
  );

  perform pg_temp.add_transcript(v_revalidate, 'late own transcript', 'es', 'vendor/late');

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', v_owner, v_request),
    'target already has its own transcript'
  );
  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_revalidate),
    'late own transcript blocks approval'
  );

  delete from public.content_text_assets
  where content_item_id = v_revalidate and source_type = 'transcript';

  perform public.decide_transcript_link(v_owner, v_request, true);
  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_revalidate),
    'approval succeeds after the own transcript is removed'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Unlink, stale unlink, and replay.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target uuid := pg_temp.state('target');
  v_request uuid;
  v_stale uuid;
  v_row public.transcript_link_requests%rowtype;
  v_status text;
begin
  perform pg_temp.expect_error(
    format(
      'select public.propose_transcript_link(%L, %L, %L, %L, %L, null)',
      v_owner, 'agent-unlink', pg_temp.state('no_transcript'), v_target, 'unlink'
    ),
    'transcript link not found'
  );

  v_request := public.propose_transcript_link(
    v_owner, 'agent-unlink', v_source, v_target, 'unlink', 'owner wants its own transcript'
  );

  perform public.decide_transcript_link(v_owner, v_request, true);

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_request;

  perform pg_temp.assert_true(v_row.status = 'approved', 'unlink approval is persisted');
  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_target),
    'approved unlink removes the link'
  );
  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 0,
    'unlink removes the projected transcript'
  );
  select transcription_status into strict v_status
  from public.content_items where id = v_target;
  perform pg_temp.assert_true(v_status = 'pending', 'unlink leaves the target status untouched');

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', v_owner, v_request),
    'not pending'
  );

  update public.content_items
  set transcription_status = 'processing'
  where id = v_target;
  perform pg_temp.assert_true(
    (select transcription_status from public.content_items where id = v_target) = 'processing',
    'processing is allowed after unlink'
  );
  update public.content_items
  set transcription_status = 'pending'
  where id = v_target;

  -- Re-link, then prepare an unlink request against the first link.
  v_request := public.propose_transcript_link(
    v_owner, 'agent-relink', v_source, v_target, 'link', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  v_stale := public.propose_transcript_link(
    v_owner, 'agent-stale-unlink', v_source, v_target, 'unlink', null
  );

  -- Simulate another approved unlink followed by a new link before the stale
  -- request is decided.
  delete from public.transcript_links where target_id = v_target;

  v_request := public.propose_transcript_link(
    v_owner, 'agent-relink-2', v_source, v_target, 'link', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  -- Make the ordering unambiguous even if both statements share a timestamp.
  update public.transcript_link_requests
  set created_at = (
    select created_at - interval '1 second'
    from public.transcript_links
    where target_id = v_target
  )
  where id = v_stale;

  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, true)', v_owner, v_stale),
    'changed since the request'
  );

  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_target),
    'stale unlink does not delete the new link'
  );

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_stale;

  perform pg_temp.assert_true(v_row.status = 'pending', 'stale unlink stays pending');

  perform public.decide_transcript_link(v_owner, v_stale, false);

  select * into strict v_row
  from public.transcript_link_requests
  where id = v_stale;

  perform pg_temp.assert_true(v_row.status = 'rejected', 'stale unlink can still be rejected');
  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_target),
    'rejecting the stale request keeps the new link'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Source asset deletion/recreation propagates; item deletion cascades.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('transient_source');
  v_target uuid := pg_temp.state('transient_target');
  v_request uuid;
begin
  v_request := public.propose_transcript_link(
    v_owner, 'agent-transient', v_source, v_target, 'link', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  perform pg_temp.assert_true(
    (select content from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 'transcript transitorio',
    'transient link projects the source transcript'
  );

  delete from public.content_text_assets
  where content_item_id = v_source and source_type = 'transcript';

  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 0,
    'deleting the source asset removes the projection'
  );
  perform pg_temp.assert_true(
    exists (select 1 from public.transcript_links where target_id = v_target),
    'deleting the source asset does not delete the link row'
  );

  perform pg_temp.add_transcript(v_source, 'transcript restaurado', 'es', 'vendor/restored');

  perform pg_temp.assert_true(
    (select content from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 'transcript restaurado',
    'recreating the source asset restores the projection'
  );

  delete from public.content_items where id = v_source;

  perform pg_temp.assert_true(
    not exists (select 1 from public.transcript_links where target_id = v_target),
    'deleting the source item cascades the link'
  );
  perform pg_temp.assert_true(
    (select count(*) from public.effective_content_text_assets
     where content_item_id = v_target and source_type = 'transcript') = 0,
    'cascaded link removes the projection'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Decision argument validation.
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
begin
  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(null, %L, true)', gen_random_uuid()),
    'invalid decision'
  );
  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, null, true)', v_owner),
    'invalid decision'
  );
  perform pg_temp.expect_error(
    format('select public.decide_transcript_link(%L, %L, null)', v_owner, gen_random_uuid()),
    'invalid decision'
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 11. The RPCs work with the actual service_role grants (not just as owner).
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner uuid := pg_temp.state('owner');
  v_source uuid := pg_temp.state('source');
  v_target uuid;
  v_request uuid;
begin
  v_target := pg_temp.make_item('youtube', pg_temp.state('conn_yt'), 'pending');

  execute 'set local role service_role';

  v_request := public.propose_transcript_link(
    v_owner, 'agent-service', v_source, v_target, 'link', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  if not exists (
    select 1 from public.transcript_links where target_id = v_target
  ) then
    raise exception 'ASSERTION FAILED: service_role approval did not create the link';
  end if;

  if (
    select count(*) from public.effective_content_text_assets
    where content_item_id = v_target and source_type = 'transcript'
  ) <> 1 then
    raise exception 'ASSERTION FAILED: service_role cannot read the linked projection';
  end if;

  begin
    update public.content_items
    set transcription_status = 'processing'
    where id = v_target;

    raise exception 'ASSERTION FAILED: service_role claim was not blocked';
  exception
    when others then
      if position('approved link' in sqlerrm) = 0 then
        raise exception 'ASSERTION FAILED: unexpected trigger error: %', sqlerrm;
      end if;
  end;

  v_request := public.propose_transcript_link(
    v_owner, 'agent-service', v_source, v_target, 'unlink', null
  );
  perform public.decide_transcript_link(v_owner, v_request, true);

  if exists (
    select 1 from public.transcript_links where target_id = v_target
  ) then
    raise exception 'ASSERTION FAILED: service_role unlink did not remove the link';
  end if;

  execute 'reset role';
end;
$$;

rollback;
