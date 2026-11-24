begin;

-- NULL represents a standalone publication. Keep the existing foreign key:
-- deleting a script still cascades only to its linked jobs.
alter table public.script_publish_jobs
  alter column script_id drop not null,
  drop constraint script_publish_jobs_script_id_connection_id_upload_id_key,
  add constraint script_publish_jobs_script_id_connection_id_upload_id_key
    unique nulls not distinct (script_id, connection_id, upload_id);

-- Keep the same RPC signature and receipt predicates for deployed callers.
create or replace function public.complete_script_publish_receipt(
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
    and j.script_id is not distinct from p_script_id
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

commit;
