-- Many-to-many script/publication links. A script can be linked to many
-- published pieces; each published piece has at most one bridge row/script.
--
-- Run with --single-transaction. The lock serializes the one-time backfill
-- against legacy singular writes until the migration commits.
lock table public.content_scripts, public.content_items in share row exclusive mode;

create table if not exists public.content_item_scripts (
  content_item_id uuid primary key
    references public.content_items(id) on delete cascade,
  script_id uuid not null
    references public.content_scripts(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists content_item_scripts_script_id_idx
  on public.content_item_scripts (script_id);

alter table public.content_item_scripts enable row level security;
revoke all on table public.content_item_scripts from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.content_item_scripts to service_role;

-- Preserve the singular associations stored by the previous app. The legacy
-- content_scripts.source_content_item_id column stays in place for rollback
-- compatibility, but after this migration it is not a read source.
insert into public.content_item_scripts (content_item_id, script_id, created_at)
select distinct on (script.source_content_item_id)
  script.source_content_item_id,
  script.id,
  script.created_at
from public.content_scripts as script
where script.source_content_item_id is not null
order by script.source_content_item_id, script.updated_at desc, script.id
on conflict (content_item_id) do nothing;

comment on column public.content_scripts.source_content_item_id is
  'Deprecated: superseded by public.content_item_scripts. Do not use as a read source.';

create or replace function public.replace_content_script_association(
  p_content_item_id uuid,
  p_script_id uuid,
  p_expected_current_script_id uuid
)
returns table(previous_script_id uuid, script_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current_script_id uuid;
begin
  -- The content_items row lock serializes every link change for this piece,
  -- including the missing-row case where FOR UPDATE cannot lock a bridge row.
  perform 1
  from public.content_items
  where id = p_content_item_id
  for update;

  if not found then
    raise exception using errcode = '23503', message = 'content item not found';
  end if;

  select link.script_id
  into v_current_script_id
  from public.content_item_scripts as link
  where link.content_item_id = p_content_item_id;

  if v_current_script_id is distinct from p_expected_current_script_id then
    raise exception using errcode = 'P0001', message = 'content script association conflict';
  end if;

  if p_script_id is not null then
    -- Key-share blocks a concurrent delete without taking a write lock on the
    -- script row.
    perform 1
    from public.content_scripts
    where id = p_script_id
    for key share;

    if not found then
      raise exception using errcode = '23503', message = 'content script not found';
    end if;
  end if;

  if v_current_script_id is distinct from p_script_id then
    -- Touch the affected scripts before changing the bridge so a concurrent
    -- script delete cannot form a bridge -> script lock cycle. The BEFORE
    -- UPDATE trigger keeps the same UTC timestamp contract.
    update public.content_scripts
    set updated_at = timezone('utc', now())
    where id = any (array_remove(array[v_current_script_id, p_script_id], null::uuid));
  end if;

  if p_script_id is null then
    delete from public.content_item_scripts
    where content_item_id = p_content_item_id;
  elsif v_current_script_id is distinct from p_script_id then
    insert into public.content_item_scripts (content_item_id, script_id)
    values (p_content_item_id, p_script_id)
    on conflict (content_item_id) do update
      set script_id = excluded.script_id;
  end if;

  return query select v_current_script_id, p_script_id;
end;
$$;

revoke all on function public.replace_content_script_association(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.replace_content_script_association(uuid, uuid, uuid)
  to service_role;

create or replace function public.create_content_script_with_association(
  p_title text,
  p_document jsonb,
  p_status text,
  p_workflow_column_id uuid,
  p_format text,
  p_scheduled_at timestamptz,
  p_target_platforms text[],
  p_target_connection_ids uuid[],
  p_creator_kind text,
  p_creator_name text,
  p_creator_agent_id text,
  p_source_content_item_id uuid
)
returns public.content_scripts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_script public.content_scripts%rowtype;
  v_current_script_id uuid;
begin
  if p_source_content_item_id is null then
    raise exception using errcode = '22023', message = 'source content item required';
  end if;

  perform 1
  from public.content_items
  where id = p_source_content_item_id
  for update;

  if not found then
    raise exception using errcode = '23503', message = 'content item not found';
  end if;

  select link.script_id
  into v_current_script_id
  from public.content_item_scripts as link
  where link.content_item_id = p_source_content_item_id;

  if v_current_script_id is not null then
    raise exception using errcode = 'P0001', message = 'content item already has another script';
  end if;

  insert into public.content_scripts (
    title,
    document,
    status,
    workflow_column_id,
    format,
    scheduled_at,
    target_platforms,
    target_connection_ids,
    creator_kind,
    creator_name,
    creator_agent_id
  ) values (
    p_title,
    p_document,
    p_status,
    p_workflow_column_id,
    p_format,
    p_scheduled_at,
    p_target_platforms,
    p_target_connection_ids,
    p_creator_kind,
    p_creator_name,
    p_creator_agent_id
  )
  returning * into v_script;

  insert into public.content_item_scripts (content_item_id, script_id)
  values (p_source_content_item_id, v_script.id);

  return v_script;
end;
$$;

revoke all on function public.create_content_script_with_association(
  text, jsonb, text, uuid, text, timestamptz, text[], uuid[], text, text, text, uuid
) from public, anon, authenticated, service_role;
grant execute on function public.create_content_script_with_association(
  text, jsonb, text, uuid, text, timestamptz, text[], uuid[], text, text, text, uuid
) to service_role;

create or replace function public.update_content_script_with_association(
  p_script_id uuid,
  p_patch jsonb,
  p_source_mode text,
  p_source_content_item_id uuid
)
returns public.content_scripts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_script public.content_scripts%rowtype;
  v_current_script_id uuid;
  v_content_item_ids uuid[];
  v_content_item_id uuid;
  v_has_patch boolean;
begin
  if p_source_mode not in ('set', 'clear') then
    raise exception using errcode = '22023', message = 'invalid source association mode';
  end if;

  if p_source_mode = 'set' and p_source_content_item_id is null then
    raise exception using errcode = '22023', message = 'source content item required';
  end if;

  if p_source_mode = 'clear' and p_source_content_item_id is not null then
    raise exception using errcode = '22023', message = 'source content item must be null for clear';
  end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid content script patch';
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_patch) as patch_key
    where patch_key not in (
      'title', 'document', 'status', 'workflow_column_id', 'format',
      'scheduled_at', 'target_platforms', 'target_connection_ids',
      'creator_kind', 'creator_name', 'creator_agent_id'
    )
  ) then
    raise exception using errcode = '22023', message = 'invalid content script patch key';
  end if;

  v_has_patch := p_patch <> '{}'::jsonb;

  if p_source_mode = 'clear' then
    select array_agg(link.content_item_id)
    into v_content_item_ids
    from public.content_item_scripts as link
    where link.script_id = p_script_id;

    if coalesce(array_length(v_content_item_ids, 1), 0) > 1 then
      raise exception using errcode = 'P0001', message = 'content script has multiple associations';
    end if;

    v_content_item_id := v_content_item_ids[1];

    if v_content_item_id is not null then
      perform 1
      from public.content_items
      where id = v_content_item_id
      for update;

      if not found then
        -- A concurrent content-item delete cascades the bridge row.
        v_content_item_id := null;
      end if;
    end if;
  else
    perform 1
    from public.content_items
    where id = p_source_content_item_id
    for update;

    if not found then
      raise exception using errcode = '23503', message = 'content item not found';
    end if;

    select link.script_id
    into v_current_script_id
    from public.content_item_scripts as link
    where link.content_item_id = p_source_content_item_id;

    if v_current_script_id is not null and v_current_script_id <> p_script_id then
      raise exception using errcode = 'P0001', message = 'content item already has another script';
    end if;
  end if;

  if v_has_patch then
    update public.content_scripts as script
    set
      title = case when p_patch ? 'title' then p_patch->>'title' else script.title end,
      document = case when p_patch ? 'document' then p_patch->'document' else script.document end,
      status = case when p_patch ? 'status' then p_patch->>'status' else script.status end,
      workflow_column_id = case
        when p_patch ? 'workflow_column_id' then (p_patch->>'workflow_column_id')::uuid
        else script.workflow_column_id
      end,
      format = case when p_patch ? 'format' then p_patch->>'format' else script.format end,
      scheduled_at = case
        when p_patch ? 'scheduled_at' then (p_patch->>'scheduled_at')::timestamptz
        else script.scheduled_at
      end,
      target_platforms = case
        when p_patch ? 'target_platforms'
          then (array(select jsonb_array_elements_text(p_patch->'target_platforms')))::text[]
        else script.target_platforms
      end,
      target_connection_ids = case
        when p_patch ? 'target_connection_ids'
          then (array(select jsonb_array_elements_text(p_patch->'target_connection_ids')))::uuid[]
        else script.target_connection_ids
      end,
      creator_kind = case when p_patch ? 'creator_kind' then p_patch->>'creator_kind' else script.creator_kind end,
      creator_name = case when p_patch ? 'creator_name' then p_patch->>'creator_name' else script.creator_name end,
      creator_agent_id = case when p_patch ? 'creator_agent_id' then p_patch->>'creator_agent_id' else script.creator_agent_id end
    where script.id = p_script_id
    returning * into v_script;
  elsif p_source_mode = 'clear' and v_content_item_id is not null then
    -- Serialize the ambiguity re-check and mark the script as edited.
    update public.content_scripts
    set updated_at = timezone('utc', now())
    where id = p_script_id
    returning * into v_script;
  else
    select *
    into v_script
    from public.content_scripts
    where id = p_script_id;
  end if;

  if v_script.id is null then
    raise exception using errcode = '23503', message = 'content script not found';
  end if;

  if p_source_mode = 'set' then
    if v_current_script_id is null then
      -- Key-share keeps a concurrent delete from racing the bridge insert
      -- without adding another write lock on the script.
      perform 1
      from public.content_scripts
      where id = p_script_id
      for key share;

      if not found then
        raise exception using errcode = '23503', message = 'content script not found';
      end if;

      if not v_has_patch then
        -- A link-only edit still counts as an edit. Do it before the bridge
        -- change to keep the same lock order as replace_content_script_association.
        update public.content_scripts
        set updated_at = timezone('utc', now())
        where id = p_script_id
        returning * into v_script;
      end if;

      insert into public.content_item_scripts (content_item_id, script_id)
      values (p_source_content_item_id, p_script_id);
    end if;
  elsif v_content_item_id is not null then
    select array_agg(link.content_item_id)
    into v_content_item_ids
    from public.content_item_scripts as link
    where link.script_id = p_script_id;

    if coalesce(array_length(v_content_item_ids, 1), 0) > 1 then
      raise exception using errcode = 'P0001', message = 'content script has multiple associations';
    end if;

    if v_content_item_ids[1] is not null and v_content_item_ids[1] <> v_content_item_id then
      raise exception using errcode = 'P0001', message = 'content script association changed';
    end if;

    if v_content_item_ids[1] is not null then
      delete from public.content_item_scripts
      where content_item_id = v_content_item_id and script_id = p_script_id;
    end if;
  end if;

  return v_script;
end;
$$;

revoke all on function public.update_content_script_with_association(
  uuid, jsonb, text, uuid
) from public, anon, authenticated, service_role;
grant execute on function public.update_content_script_with_association(
  uuid, jsonb, text, uuid
) to service_role;
