insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('publication-videos', 'publication-videos', false, 52428800, array['video/mp4'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No browser access even if another feature adds a permissive Storage policy.
-- Server-side signing uses the service role; signed operations are capabilities.
create policy publication_videos_private_objects on storage.objects
  as restrictive for all to public
  using (bucket_id <> 'publication-videos')
  with check (bucket_id <> 'publication-videos');

create policy publication_videos_private_bucket on storage.buckets
  as restrictive for all to public
  using (id <> 'publication-videos')
  with check (id <> 'publication-videos');

create table public.script_publish_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  -- Historical scripts and their legacy platform connections are the parents.
  -- Hard-deleting either parent removes its dependent jobs, not the other parent
  -- or any provider posts. Disconnect (an UPDATE) preserves job history.
  script_id uuid not null references public.content_scripts(id) on delete cascade,
  connection_id uuid not null references public.platform_connections(id) on delete cascade,
  upload_id uuid not null,
  platform text not null check (platform in ('instagram', 'tiktok')),
  caption text not null check (char_length(caption) <= 2200),
  status text not null default 'starting' check (status in (
    'starting', 'processing', 'publishing', 'sent_to_tiktok', 'published', 'failed', 'uncertain'
  )),
  provider_id text check (char_length(provider_id) <= 256 and provider_id ~ '^[A-Za-z0-9_~.-]+$'),
  remote_post_id text check (char_length(remote_post_id) <= 256 and remote_post_id ~ '^[A-Za-z0-9_~.-]+$'),
  error_code text check (error_code in (
    'publication_failed', 'media_missing', 'media_invalid', 'connection_unavailable',
    'provider_rejected', 'provider_unavailable', 'provider_rate_limited',
    'provider_timeout', 'provider_result_unknown'
  )),
  version integer not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (script_id, connection_id, upload_id)
);

create index script_publish_jobs_list_idx
  on public.script_publish_jobs (owner_id, script_id, created_at desc, id desc);
create index script_publish_jobs_connection_id_idx
  on public.script_publish_jobs (connection_id);

create trigger set_script_publish_jobs_updated_at
  before update on public.script_publish_jobs
  for each row execute function public.set_updated_at();

alter table public.script_publish_jobs enable row level security;
revoke all on public.script_publish_jobs from public, anon, authenticated, service_role;
grant select, insert, update on public.script_publish_jobs to service_role;

-- Confirm a provider mutation against the current row, not a stale lease version.
-- At READ COMMITTED, UPDATE rechecks these predicates after a concurrent writer.
create function public.complete_script_publish_receipt(
  p_job_id uuid,
  p_owner_id uuid,
  p_script_id uuid,
  p_connection_id uuid,
  p_upload_id uuid,
  p_platform text,
  p_kind text,
  p_container_id text,
  p_receipt_id text
)
returns setof public.script_publish_jobs
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.script_publish_jobs as j
  set status = case when p_kind = 'init' then 'processing' else 'published' end,
      provider_id = case when p_kind = 'init' then p_receipt_id else j.provider_id end,
      remote_post_id = case when p_kind = 'publish' then p_receipt_id else j.remote_post_id end,
      error_code = null,
      version = j.version + 1
  where j.id = p_job_id
    and j.owner_id = p_owner_id
    and j.script_id = p_script_id
    and j.connection_id = p_connection_id
    and j.upload_id = p_upload_id
    and j.platform = p_platform
    and j.remote_post_id is null
    and case
      when p_platform = 'instagram' then p_receipt_id ~ '^[1-9][0-9]{0,31}$'
      when p_platform = 'tiktok' then p_receipt_id ~ '^[A-Za-z0-9_~.-]{1,64}$'
      else false
    end
    and (
      (p_kind = 'init' and p_container_id is null and j.provider_id is null
        and (j.status = 'starting' or (j.status = 'uncertain' and j.error_code = 'provider_result_unknown')))
      or
      (p_kind = 'publish' and j.platform = 'instagram' and j.provider_id = p_container_id
        and p_container_id ~ '^[1-9][0-9]{0,31}$'
        and j.status in ('publishing', 'uncertain', 'published'))
    )
  returning j.*;
$$;

revoke all on function public.complete_script_publish_receipt(uuid, uuid, uuid, uuid, uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.complete_script_publish_receipt(uuid, uuid, uuid, uuid, uuid, text, text, text, text)
  to service_role;
