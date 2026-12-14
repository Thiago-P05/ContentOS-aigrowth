-- Owner-approved links that let a content item reuse another account's
-- transcript without writing to the original rows.
--
-- Invariants (checked when proposing and revalidated under lock on approval):
--   * both items belong to active, legacy platform_connections;
--   * the two items are on different platforms;
--   * the source has a direct, non-empty transcript asset;
--   * the target has neither an own transcript nor another linked transcript;
--   * the link graph stays a forest: no self-links, chains, or cycles.
--
-- Approval never changes content_items.transcription_status. Readers derive
-- "ready" from public.effective_content_text_assets instead.
--
-- Timestamps use clock_timestamp() (not transaction-start now()) because the
-- stale-unlink check orders a link row against the unlink request that observed
-- it. Requests and links are append/decide-only from the service role.

create table public.transcript_link_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  client_id text not null
    check (client_id = btrim(client_id) and char_length(client_id) > 0),
  source_id uuid not null
    references public.content_items(id) on delete cascade,
  target_id uuid not null
    references public.content_items(id) on delete cascade,
  action text not null check (action in ('link', 'unlink')),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reason text,
  created_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz,
  constraint transcript_link_requests_distinct_items
    check (source_id <> target_id),
  constraint transcript_link_requests_decision_consistency
    check (
      (status = 'pending' and decided_at is null)
      or (status in ('approved', 'rejected') and decided_at is not null)
    )
);

create index transcript_link_requests_owner_status_created_idx
  on public.transcript_link_requests (owner_id, status, created_at);
create index transcript_link_requests_source_id_idx
  on public.transcript_link_requests (source_id);
create index transcript_link_requests_target_action_idx
  on public.transcript_link_requests (target_id, action, status);

create table public.transcript_links (
  target_id uuid primary key
    references public.content_items(id) on delete cascade,
  source_id uuid not null
    references public.content_items(id) on delete cascade,
  owner_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  request_id uuid
    references public.transcript_link_requests(id) on delete set null,
  constraint transcript_links_distinct_items
    check (target_id <> source_id)
);

create index transcript_links_owner_created_idx
  on public.transcript_links (owner_id, created_at desc);
create index transcript_links_source_id_idx
  on public.transcript_links (source_id);
create index transcript_links_request_id_idx
  on public.transcript_links (request_id);

alter table public.transcript_link_requests enable row level security;
alter table public.transcript_links enable row level security;

revoke all on table public.transcript_link_requests
  from public, anon, authenticated, service_role;
revoke all on table public.transcript_links
  from public, anon, authenticated, service_role;

grant select, insert, update on table public.transcript_link_requests
  to service_role;
grant select, insert, update, delete on table public.transcript_links
  to service_role;

-- Null means "approvable"; otherwise the text is the reason to reject.
-- SECURITY INVOKER: callers need their own privileges on the referenced tables.
create or replace function public.transcript_link_rejection_reason(
  p_source_id uuid,
  p_target_id uuid
)
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_source public.content_items%rowtype;
  v_target public.content_items%rowtype;
begin
  if p_source_id is null or p_target_id is null then
    return 'source and target are required';
  end if;

  if p_source_id = p_target_id then
    return 'source and target must differ';
  end if;

  select *
  into v_source
  from public.content_items
  where id = p_source_id;

  if not found then
    return 'source content not found';
  end if;

  select *
  into v_target
  from public.content_items
  where id = p_target_id;

  if not found then
    return 'target content not found';
  end if;

  if v_source.connection_id is null or v_target.connection_id is null then
    return 'both items need an active legacy connection';
  end if;

  if v_source.platform = v_target.platform then
    return 'source and target must be on different platforms';
  end if;

  if not exists (
    select 1
    from public.platform_connections as connection
    where connection.id = v_source.connection_id
      and connection.status = 'active'
      and connection.platform = v_source.platform
  ) then
    return 'source connection is not active';
  end if;

  if not exists (
    select 1
    from public.platform_connections as connection
    where connection.id = v_target.connection_id
      and connection.status = 'active'
      and connection.platform = v_target.platform
  ) then
    return 'target connection is not active';
  end if;

  -- The link graph is a forest of target -> source edges. A source that is
  -- already a target, or a target that already feeds another target, would
  -- create a chain (and, in the second case, a cycle if the edges meet).
  if exists (
    select 1
    from public.transcript_links as link
    where link.target_id = p_source_id
  ) then
    return 'source already uses a linked transcript (chain not allowed)';
  end if;

  if exists (
    select 1
    from public.transcript_links as link
    where link.source_id = p_target_id
  ) then
    return 'target already provides a linked transcript (chain not allowed)';
  end if;

  if exists (
    select 1
    from public.transcript_links as link
    where link.target_id = p_target_id
  ) then
    return 'target already has a linked transcript';
  end if;

  if exists (
    select 1
    from public.content_text_assets as asset
    where asset.content_item_id = p_target_id
      and asset.source_type = 'transcript'
  ) then
    return 'target already has its own transcript';
  end if;

  if not exists (
    select 1
    from public.content_text_assets as asset
    where asset.content_item_id = p_source_id
      and asset.source_type = 'transcript'
      and length(btrim(asset.content)) > 0
  ) then
    return 'source has no direct non-empty transcript';
  end if;

  return null;
end;
$$;

revoke all on function public.transcript_link_rejection_reason(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.transcript_link_rejection_reason(uuid, uuid)
  to service_role;

create or replace function public.propose_transcript_link(
  p_owner_id uuid,
  p_client_id text,
  p_source_id uuid,
  p_target_id uuid,
  p_action text,
  p_reason text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_client_id text;
  v_reason text;
  v_request_id uuid;
begin
  if p_owner_id is null then
    raise exception using errcode = '22023', message = 'owner is required';
  end if;

  v_client_id := btrim(p_client_id);

  if v_client_id is null or v_client_id = '' then
    raise exception using errcode = '22023', message = 'client is required';
  end if;

  if p_source_id is null or p_target_id is null then
    raise exception using errcode = '22023', message = 'source and target are required';
  end if;

  if p_source_id = p_target_id then
    raise exception using errcode = '22023', message = 'source and target must differ';
  end if;

  if p_action is null or p_action not in ('link', 'unlink') then
    raise exception using errcode = '22023', message = 'invalid action';
  end if;

  if p_action = 'link' then
    -- Fast feedback only. decide_transcript_link revalidates under lock.
    v_reason := public.transcript_link_rejection_reason(p_source_id, p_target_id);

    if v_reason is not null then
      raise exception using errcode = 'P0001',
        message = 'transcript link rejected: ' || v_reason;
    end if;
  else
    -- The caller must name the link it observed, otherwise a later relink
    -- could be unlinked by a request that never saw it.
    perform 1
    from public.transcript_links as link
    where link.target_id = p_target_id
      and link.source_id = p_source_id
      and link.owner_id = p_owner_id;

    if not found then
      raise exception using errcode = 'P0001',
        message = 'transcript link not found';
    end if;
  end if;

  insert into public.transcript_link_requests (
    owner_id,
    client_id,
    source_id,
    target_id,
    action,
    reason
  ) values (
    p_owner_id,
    v_client_id,
    p_source_id,
    p_target_id,
    p_action,
    nullif(btrim(p_reason), '')
  )
  returning id into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.propose_transcript_link(
  uuid, text, uuid, uuid, text, text
) from public, anon, authenticated, service_role;
grant execute on function public.propose_transcript_link(
  uuid, text, uuid, uuid, text, text
) to service_role;

create or replace function public.decide_transcript_link(
  p_owner_id uuid,
  p_request_id uuid,
  p_approve boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_snapshot public.transcript_link_requests%rowtype;
  v_request public.transcript_link_requests%rowtype;
  v_link public.transcript_links%rowtype;
  v_reason text;
begin
  if p_owner_id is null or p_request_id is null or p_approve is null then
    raise exception using errcode = '22023', message = 'invalid decision';
  end if;

  -- Read once without a lock only to learn the two content items. The request
  -- is re-read under its own lock after the content-item locks below.
  select *
  into v_snapshot
  from public.transcript_link_requests
  where id = p_request_id;

  if not found then
    raise exception using errcode = 'P0001',
      message = 'transcript link request not found';
  end if;

  if v_snapshot.owner_id is distinct from p_owner_id then
    raise exception using errcode = 'P0001',
      message = 'transcript link request not found';
  end if;

  if v_snapshot.status <> 'pending' then
    raise exception using errcode = 'P0001',
      message = 'transcript link request is not pending';
  end if;

  if not p_approve then
    -- Rejection does not need the content items, so it only locks the request.
    select *
    into v_request
    from public.transcript_link_requests
    where id = p_request_id
    for update;

    if not found then
      raise exception using errcode = 'P0001',
        message = 'transcript link request not found';
    end if;

    if v_request.owner_id is distinct from p_owner_id then
      raise exception using errcode = 'P0001',
        message = 'transcript link request not found';
    end if;

    if v_request.status <> 'pending' then
      raise exception using errcode = 'P0001',
        message = 'transcript link request is not pending';
    end if;

    update public.transcript_link_requests
    set status = 'rejected',
        decided_at = clock_timestamp()
    where id = p_request_id;

    return;
  end if;

  -- Lock the two content items before the request. Deleting a content item
  -- cascades into requests and links, so that path locks an item before its
  -- children; using the same order avoids a request/item deadlock.
  perform 1
  from public.content_items
  where id in (v_snapshot.source_id, v_snapshot.target_id)
  order by id
  for update;

  select *
  into v_request
  from public.transcript_link_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0001',
      message = 'transcript link request not found';
  end if;

  if v_request.owner_id is distinct from p_owner_id then
    raise exception using errcode = 'P0001',
      message = 'transcript link request not found';
  end if;

  if v_request.status <> 'pending' then
    raise exception using errcode = 'P0001',
      message = 'transcript link request is not pending';
  end if;

  -- The request row is immutable except for status/decided_at. If a direct
  -- write changed what it points at while this decision waited, do not apply
  -- it to the old targets.
  if v_request.source_id <> v_snapshot.source_id
     or v_request.target_id <> v_snapshot.target_id
     or v_request.action <> v_snapshot.action
     or v_request.created_at <> v_snapshot.created_at then
    raise exception using errcode = 'P0001',
      message = 'transcript link request changed; decision rejected';
  end if;

  if v_request.action = 'link' then
    -- The target item row is locked now. A claim that won the race before this
    -- lock leaves processing behind; reject it here, at approval time, instead
    -- of letting a paid transcription overwrite the link later. Proposals stay
    -- permissive so an owner can queue one while a sync is still running.
    if exists (
      select 1
      from public.content_items
      where id = v_request.target_id
        and transcription_status = 'processing'
    ) then
      raise exception using errcode = 'P0001',
        message = 'transcript link rejected: target transcription is in progress';
    end if;

    -- The deterministic item locks above protect against two approvals that
    -- touch the same items. The transcript asset share lock keeps the approved
    -- source text from disappearing while the link is written.
    perform 1
    from public.content_text_assets
    where content_item_id = v_request.source_id
      and source_type = 'transcript'
      and length(btrim(content)) > 0
    for share;

    -- Revalidate every invariant after acquiring the locks.
    v_reason := public.transcript_link_rejection_reason(
      v_request.source_id,
      v_request.target_id
    );

    if v_reason is not null then
      raise exception using errcode = 'P0001',
        message = 'transcript link rejected: ' || v_reason;
    end if;

    update public.transcript_link_requests
    set status = 'approved',
        decided_at = clock_timestamp()
    where id = p_request_id;

    insert into public.transcript_links (
      target_id,
      source_id,
      owner_id,
      request_id
    ) values (
      v_request.target_id,
      v_request.source_id,
      v_request.owner_id,
      v_request.id
    );
  elsif v_request.action = 'unlink' then
    select *
    into v_link
    from public.transcript_links
    where target_id = v_request.target_id
    for update;

    if not found then
      raise exception using errcode = 'P0001',
        message = 'transcript link changed since the request; unlink rejected';
    end if;

    if v_link.source_id <> v_request.source_id
       or v_link.owner_id <> v_request.owner_id then
      raise exception using errcode = 'P0001',
        message = 'transcript link changed since the request; unlink rejected';
    end if;

    -- A relink that happened after the request observed the old link makes the
    -- request stale. The timestamps use clock_timestamp() so this comparison
    -- also works inside one transaction.
    if v_link.created_at >= v_request.created_at then
      raise exception using errcode = 'P0001',
        message = 'transcript link changed since the request; unlink rejected';
    end if;

    delete from public.transcript_links
    where target_id = v_request.target_id;

    update public.transcript_link_requests
    set status = 'approved',
        decided_at = clock_timestamp()
    where id = p_request_id;
  else
    raise exception using errcode = 'P0001',
      message = 'invalid transcript link request action';
  end if;
end;
$$;

revoke all on function public.decide_transcript_link(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.decide_transcript_link(uuid, uuid, boolean)
  to service_role;

-- The sync/transcription path claims work by writing processing. Once a link
-- is approved, that claim must fail even if it read the assets before approval
-- committed. The target keeps its persisted status; readers derive ready from
-- the effective view.
create or replace function public.block_linked_target_transcription()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.transcript_links as link
    where link.target_id = new.id
  ) and not exists (
    select 1
    from public.content_text_assets as asset
    where asset.content_item_id = new.id
      and asset.source_type = 'transcript'
  ) then
    raise exception using errcode = 'P0001',
      message = 'target transcript is provided by an approved link; unlink before transcribing';
  end if;

  return new;
end;
$$;

revoke all on function public.block_linked_target_transcription()
  from public, anon, authenticated, service_role;
grant execute on function public.block_linked_target_transcription()
  to service_role;

drop trigger if exists block_linked_target_transcription on public.content_items;
create trigger block_linked_target_transcription
before update of transcription_status on public.content_items
for each row
when (new.transcription_status = 'processing')
execute function public.block_linked_target_transcription();

-- Direct originals plus one projected transcript for each link whose target
-- still has no own transcript. The projection reads the source asset live, so
-- edits propagate and unlink/relink needs no backfill. Agent secrets in the
-- source raw_payload are not copied: the link projection only exposes the
-- model plus provenance keys.
--
-- SECURITY INVOKER: service_role needs SELECT on the view and its base tables.
create or replace view public.effective_content_text_assets
with (security_invoker = true)
as
select
  asset.id,
  asset.content_item_id,
  asset.source_type,
  asset.content,
  asset.language,
  -- Same allow-list as the linked projection: text assets can carry agent
  -- metadata, and none of it belongs in this read contract.
  jsonb_strip_nulls(
    jsonb_build_object(
      'model', nullif(asset.raw_payload ->> 'model', '')
    )
  ) as raw_payload,
  asset.created_at,
  asset.updated_at
from public.content_text_assets as asset
union all
select
  md5(
    'transcript-link:' || link.target_id::text || ':' || link.source_id::text
  )::uuid as id,
  link.target_id as content_item_id,
  'transcript'::text as source_type,
  source_asset.content as content,
  source_asset.language as language,
  jsonb_strip_nulls(
    jsonb_build_object(
      'model', coalesce(
        nullif(source_asset.raw_payload ->> 'model', ''),
        nullif(source_item.transcription_model, '')
      ),
      'linkedFromId', link.source_id,
      'linkedFromPlatform', source_item.platform
    )
  ) as raw_payload,
  link.created_at as created_at,
  greatest(link.created_at, source_asset.updated_at) as updated_at
from public.transcript_links as link
join public.content_items as source_item
  on source_item.id = link.source_id
join public.content_text_assets as source_asset
  on source_asset.content_item_id = link.source_id
  and source_asset.source_type = 'transcript'
  and length(btrim(source_asset.content)) > 0
where not exists (
  select 1
  from public.content_text_assets as own_asset
  where own_asset.content_item_id = link.target_id
    and own_asset.source_type = 'transcript'
);

revoke all on table public.effective_content_text_assets
  from public, anon, authenticated, service_role;
grant select on table public.effective_content_text_assets
  to service_role;

comment on table public.transcript_link_requests is
  'Owner-decided requests to link or unlink a shared transcript. Only service_role RPCs write it.';
comment on table public.transcript_links is
  'Approved target -> source transcript links. One source transcript per target.';
comment on view public.effective_content_text_assets is
  'Direct text assets plus transcripts projected from approved links for targets with no own transcript.';
comment on function public.propose_transcript_link(uuid, text, uuid, uuid, text, text) is
  'Creates a pending owner approval request and returns its id.';
comment on function public.decide_transcript_link(uuid, uuid, boolean) is
  'Approves or rejects a pending request under lock, revalidating link invariants.';
