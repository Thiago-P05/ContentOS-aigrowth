-- ============================================================
-- Content OS Local — Migrations combinadas
-- Ejecutar en el SQL Editor de tu proyecto Supabase
-- Orden: aplicar todas las migraciones de supabase/migrations en orden cronologico
-- ============================================================


-- ── 1. 20260326_init.sql ─────────────────────────────────────
create extension if not exists "pgcrypto";
create extension if not exists "vector";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram', 'tiktok')),
  external_id text not null,
  published_at timestamptz not null,
  title text,
  description text,
  caption text,
  duration_seconds integer,
  permalink text,
  thumbnail_url text,
  media_url text,
  status text not null default 'published',
  analysis_status text not null default 'pending' check (analysis_status in ('pending', 'ready', 'fallback', 'failed')),
  analysis_input_text text,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (platform, external_id)
);

create table if not exists public.content_metric_snapshots (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  source_platform text not null check (source_platform in ('instagram', 'tiktok')),
  captured_at timestamptz not null,
  metrics jsonb not null default '{}'::jsonb,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (content_item_id, source_platform, captured_at)
);

create table if not exists public.content_text_assets (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  source_type text not null check (source_type in ('platform_caption', 'official_caption', 'transcript', 'metadata_fallback')),
  content text not null,
  language text,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (content_item_id, source_type)
);

create table if not exists public.ai_insights (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  summary text not null,
  strengths jsonb not null default '[]'::jsonb,
  weaknesses jsonb not null default '[]'::jsonb,
  topics jsonb not null default '[]'::jsonb,
  hooks jsonb not null default '[]'::jsonb,
  confidence numeric(4,3) not null default 0,
  model text not null,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (content_item_id)
);

create table if not exists public.embeddings (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  embedding vector(1536) not null,
  model text not null,
  source_text text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (content_item_id)
);

create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram', 'tiktok')),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  items_processed integer not null default 0,
  items_succeeded integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists content_items_platform_published_idx on public.content_items (platform, published_at desc);
create index if not exists metric_snapshots_content_idx on public.content_metric_snapshots (content_item_id, captured_at desc);
create index if not exists sync_runs_platform_started_idx on public.sync_runs (platform, started_at desc);

drop trigger if exists set_content_items_updated_at on public.content_items;
create trigger set_content_items_updated_at
before update on public.content_items
for each row execute function public.set_updated_at();

drop trigger if exists set_content_text_assets_updated_at on public.content_text_assets;
create trigger set_content_text_assets_updated_at
before update on public.content_text_assets
for each row execute function public.set_updated_at();

drop trigger if exists set_ai_insights_updated_at on public.ai_insights;
create trigger set_ai_insights_updated_at
before update on public.ai_insights
for each row execute function public.set_updated_at();

drop trigger if exists set_embeddings_updated_at on public.embeddings;
create trigger set_embeddings_updated_at
before update on public.embeddings
for each row execute function public.set_updated_at();


-- ── 2. 20260326_embeddings_3072.sql ──────────────────────────
alter table public.embeddings
alter column embedding type vector(3072);


-- ── 3. 20260328_oauth_connections.sql ────────────────────────
create table if not exists public.platform_connections (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram', 'tiktok')),
  account_external_id text not null,
  account_username text,
  display_name text,
  access_token_encrypted text not null,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scopes jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'disconnected', 'error')),
  raw_profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (platform, account_external_id)
);

drop trigger if exists set_platform_connections_updated_at on public.platform_connections;
create trigger set_platform_connections_updated_at
before update on public.platform_connections
for each row execute function public.set_updated_at();

create index if not exists platform_connections_platform_status_idx
on public.platform_connections (platform, status, created_at desc);

alter table public.content_items
  add column if not exists connection_id uuid references public.platform_connections(id) on delete set null;

alter table public.sync_runs
  add column if not exists connection_id uuid references public.platform_connections(id) on delete set null;

create index if not exists content_items_connection_published_idx
on public.content_items (connection_id, published_at desc);

create index if not exists sync_runs_connection_started_idx
on public.sync_runs (connection_id, started_at desc);

alter table public.content_items
  drop constraint if exists content_items_platform_check;

alter table public.content_items
  add constraint content_items_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table public.content_metric_snapshots
  drop constraint if exists content_metric_snapshots_source_platform_check;

alter table public.content_metric_snapshots
  add constraint content_metric_snapshots_source_platform_check
  check (source_platform in ('instagram', 'tiktok'));

alter table public.sync_runs
  drop constraint if exists sync_runs_platform_check;

alter table public.sync_runs
  add constraint sync_runs_platform_check
  check (platform in ('instagram', 'tiktok'));


-- ── 4. 20260330_phase2_performance.sql ───────────────────────
create extension if not exists pg_trgm;

create index if not exists content_items_platform_analysis_published_idx
on public.content_items (platform, analysis_status, published_at desc);

create index if not exists content_items_platform_connection_analysis_published_idx
on public.content_items (platform, connection_id, analysis_status, published_at desc);

create index if not exists content_items_title_trgm_idx
on public.content_items using gin (title gin_trgm_ops);

create index if not exists content_items_description_trgm_idx
on public.content_items using gin (description gin_trgm_ops);

create index if not exists content_items_caption_trgm_idx
on public.content_items using gin (caption gin_trgm_ops);

create index if not exists sync_runs_platform_connection_started_idx
on public.sync_runs (platform, connection_id, started_at desc);

create or replace view public.latest_content_metric_snapshots as
select distinct on (content_item_id)
  id,
  content_item_id,
  source_platform,
  captured_at,
  metrics,
  raw_payload,
  created_at
from public.content_metric_snapshots
order by content_item_id, captured_at desc;


-- ── 5. 20260331_comments_and_spark.sql ───────────────────────
create table if not exists public.platform_comments (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram', 'tiktok')),
  connection_id uuid not null references public.platform_connections(id) on delete cascade,
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  external_comment_id text not null,
  author_username text,
  author_display_name text,
  text text not null,
  commented_at timestamptz not null,
  like_count integer not null default 0,
  is_reply boolean not null default false,
  parent_comment_external_id text,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (platform, external_comment_id)
);

drop trigger if exists set_platform_comments_updated_at on public.platform_comments;
create trigger set_platform_comments_updated_at
before update on public.platform_comments
for each row execute function public.set_updated_at();

create index if not exists platform_comments_connection_commented_idx
on public.platform_comments (connection_id, commented_at desc);

create index if not exists platform_comments_content_commented_idx
on public.platform_comments (content_item_id, commented_at desc);

create table if not exists public.spark_threads (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  platform text not null check (platform in ('instagram', 'tiktok')),
  connection_id uuid references public.platform_connections(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists set_spark_threads_updated_at on public.spark_threads;
create trigger set_spark_threads_updated_at
before update on public.spark_threads
for each row execute function public.set_updated_at();

create index if not exists spark_threads_updated_idx
on public.spark_threads (updated_at desc);

create table if not exists public.spark_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.spark_threads(id) on delete cascade,
  role text not null check (role in ('system', 'user', 'assistant')),
  content text not null,
  model text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists spark_messages_thread_created_idx
on public.spark_messages (thread_id, created_at asc);


-- ── 6. 20260403_platform_metric_expansion.sql ────────────────
alter table if exists public.platform_daily_insights
  add column if not exists likes bigint,
  add column if not exists comments bigint,
  add column if not exists shares bigint,
  add column if not exists saves bigint,
  add column if not exists watch_time_minutes numeric,
  add column if not exists average_view_duration_seconds numeric,
  add column if not exists subscribers_gained bigint,
  add column if not exists subscribers_lost bigint;


-- ── 7. 20260403_spark_agent_type.sql ─────────────────────────
alter table public.spark_threads
  add column if not exists agent_type text;

update public.spark_threads
set agent_type = coalesce(agent_type, 'content_assistant')
where agent_type is null;

alter table public.spark_threads
  alter column agent_type set default 'content_assistant';

alter table public.spark_threads
  alter column agent_type set not null;

delete from public.spark_threads
where agent_type in ('brainstormer', 'copywriting', 'video_editor');

alter table public.spark_threads
  drop constraint if exists spark_threads_agent_type_check;

alter table public.spark_threads
  add constraint spark_threads_agent_type_check
  check (agent_type in ('content_assistant', 'designer'));

create index if not exists spark_threads_agent_type_updated_at_idx
  on public.spark_threads (agent_type, updated_at desc);


-- ── 8. 20260404_connection_briefs_and_strategic_analysis.sql ─
create table if not exists public.platform_connection_briefs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.platform_connections(id) on delete cascade,
  offer text not null default '',
  ideal_customer_profile text not null default '',
  core_pain text not null default '',
  desired_outcome text not null default '',
  differentiator text not null default '',
  tone_guidelines text not null default '',
  avoid_guidelines text not null default '',
  primary_cta text not null default '',
  notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists platform_connection_briefs_connection_id_key
  on public.platform_connection_briefs (connection_id);

drop trigger if exists set_platform_connection_briefs_updated_at on public.platform_connection_briefs;
create trigger set_platform_connection_briefs_updated_at
before update on public.platform_connection_briefs
for each row execute function public.set_updated_at();

alter table public.ai_insights
  add column if not exists improvements jsonb not null default '[]'::jsonb;

alter table public.ai_insights
  add column if not exists hook_type text;

alter table public.ai_insights
  add column if not exists hook_assessment text;

alter table public.ai_insights
  add column if not exists evidence_mode text not null default 'text_only';

insert into public.platform_connection_briefs (
  connection_id,
  offer,
  ideal_customer_profile,
  core_pain,
  desired_outcome,
  differentiator,
  tone_guidelines,
  avoid_guidelines,
  primary_cta,
  notes
)
select
  id,
  'Ahorro tiempo y dinero a empresas con Inteligencia Artificial.',
  'Hombre de 35 a 45 anos, dueno de una pyme o empresa estable, con familia, estabilidad economica y poco tiempo. Tiene bajo conocimiento tecnico en inteligencia artificial, pero quiere crecer la empresa, ahorrar tiempo y ganar mas dinero sin sacrificar su vida personal.',
  'Le falta tiempo. Siente que el negocio depende demasiado de el, no puede dedicarle el tiempo que quiere a su familia, quiere aprender y crecer pero no llega.',
  'Quiere recuperar tiempo, crecer la empresa sin estar pendiente todo el dia y ganar mas dinero sin sacrificar a su familia.',
  'Conozco bien los problemas del empresario pyme y tengo experiencia aplicando inteligencia artificial y automatizaciones en empresas para resolverlos de forma realista.',
  'Profesional, educado y tranquilo. Claro, simple y directo. Sin tecnicismos innecesarios. Tiene que sonar entendible para alguien no tecnico.',
  'Evitar tono demasiado tecnico, academico, marketinero, soberbio o exageradamente vendedor. No recomendar complejidad innecesaria ni jerga dificil.',
  'Buscar que la audiencia comente una palabra para abrir conversacion por Instagram DM y prospectar desde ahi.',
  ''
from public.platform_connections
on conflict (connection_id) do nothing;


-- €€ 9. 20260409_remove_youtube_support.sql €
delete from public.platform_comments
where platform = 'youtube';

delete from public.spark_messages
where thread_id in (
  select id
  from public.spark_threads
  where platform = 'youtube'
);

delete from public.spark_threads
where platform = 'youtube';

delete from public.content_metric_snapshots
where source_platform = 'youtube';

delete from public.sync_runs
where platform = 'youtube';

delete from public.platform_daily_insights
where platform = 'youtube';

delete from public.content_items
where platform = 'youtube';

delete from public.platform_connections
where platform = 'youtube';

alter table if exists public.platform_connections
  drop constraint if exists platform_connections_platform_check;

alter table if exists public.platform_connections
  add constraint platform_connections_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table if exists public.content_items
  drop constraint if exists content_items_platform_check;

alter table if exists public.content_items
  add constraint content_items_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table if exists public.content_metric_snapshots
  drop constraint if exists content_metric_snapshots_source_platform_check;

alter table if exists public.content_metric_snapshots
  add constraint content_metric_snapshots_source_platform_check
  check (source_platform in ('instagram', 'tiktok'));

alter table if exists public.sync_runs
  drop constraint if exists sync_runs_platform_check;

alter table if exists public.sync_runs
  add constraint sync_runs_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table if exists public.platform_comments
  drop constraint if exists platform_comments_platform_check;

alter table if exists public.platform_comments
  add constraint platform_comments_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table if exists public.spark_threads
  drop constraint if exists spark_threads_platform_check;

alter table if exists public.spark_threads
  add constraint spark_threads_platform_check
  check (platform in ('instagram', 'tiktok'));

alter table if exists public.platform_daily_insights
  drop constraint if exists platform_daily_insights_platform_check;

alter table if exists public.platform_daily_insights
  add constraint platform_daily_insights_platform_check
  check (platform in ('instagram', 'tiktok'));

-- 10. 20260422_reel_transcription_status.sql
alter table public.content_items
  add column if not exists transcription_status text not null default 'not_applicable';
alter table public.content_items
  add column if not exists transcription_model text;
alter table public.content_items
  add column if not exists transcription_error text;
alter table public.content_items
  add column if not exists transcription_updated_at timestamptz;
alter table public.content_items
  drop constraint if exists content_items_transcription_status_check;
alter table public.content_items
  add constraint content_items_transcription_status_check
  check (transcription_status in ('not_applicable', 'pending', 'processing', 'ready', 'failed'));
update public.content_items as ci
set
  transcription_status = 'ready',
  transcription_model = coalesce(nullif(ci.transcription_model, ''), nullif(cta.raw_payload ->> 'model', '')),
  transcription_error = null,
  transcription_updated_at = coalesce(ci.transcription_updated_at, cta.updated_at)
from public.content_text_assets as cta
where cta.content_item_id = ci.id
  and cta.source_type = 'transcript'
  and length(trim(cta.content)) > 0;
update public.content_items
set
  transcription_status = 'pending',
  transcription_error = null
where transcription_status = 'not_applicable'
  and platform = 'instagram'
  and media_url is not null
  and coalesce(raw_payload ->> 'media_product_type', '') = 'REELS';

-- 11. 20260424_two_agents_only.sql
delete from public.spark_threads
where agent_type in ('brainstormer', 'copywriting', 'video_editor');

alter table public.spark_threads
  alter column agent_type set default 'content_assistant';

alter table public.spark_threads
  drop constraint if exists spark_threads_agent_type_check;

alter table public.spark_threads
  add constraint spark_threads_agent_type_check
  check (agent_type in ('content_assistant', 'designer'));

-- 12. 20260424_competition_analysis.sql
create table if not exists public.competitor_profiles (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram')),
  username text not null,
  source_url text not null,
  display_name text,
  biography text,
  profile_image_url text,
  follower_count bigint,
  following_count bigint,
  posts_count bigint,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (platform, username)
);

drop trigger if exists set_competitor_profiles_updated_at on public.competitor_profiles;
create trigger set_competitor_profiles_updated_at
before update on public.competitor_profiles
for each row execute function public.set_updated_at();

create index if not exists competitor_profiles_platform_username_idx
  on public.competitor_profiles (platform, username);

create table if not exists public.competitor_analysis_runs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.competitor_profiles(id) on delete cascade,
  requested_url text not null,
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  error_message text,
  source_provider text not null default 'apify',
  report_payload jsonb not null default '{}'::jsonb,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists set_competitor_analysis_runs_updated_at on public.competitor_analysis_runs;
create trigger set_competitor_analysis_runs_updated_at
before update on public.competitor_analysis_runs
for each row execute function public.set_updated_at();

create index if not exists competitor_analysis_runs_profile_started_idx
  on public.competitor_analysis_runs (profile_id, started_at desc);

create index if not exists competitor_analysis_runs_status_started_idx
  on public.competitor_analysis_runs (status, started_at desc);

create table if not exists public.competitor_content_snapshots (
  id uuid primary key default gen_random_uuid(),
  analysis_run_id uuid not null references public.competitor_analysis_runs(id) on delete cascade,
  external_post_id text not null,
  permalink text,
  caption text,
  media_type text not null default 'unknown'
    check (media_type in ('reel', 'carousel', 'image', 'video', 'unknown')),
  published_at timestamptz,
  thumbnail_url text,
  like_count bigint,
  comment_count bigint,
  view_count bigint,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (analysis_run_id, external_post_id)
);

create index if not exists competitor_content_snapshots_run_published_idx
  on public.competitor_content_snapshots (analysis_run_id, published_at desc);

-- 13. 20260426_automations.sql
create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('opusclip_video_clipper')),
  status text not null default 'created'
    check (status in ('created', 'uploading', 'queued', 'processing', 'ready', 'failed')),
  title text not null,
  source_filename text,
  source_mime_type text,
  source_size_bytes bigint,
  provider text not null default 'opusclip',
  provider_project_id text,
  provider_upload_id text,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists set_automation_runs_updated_at on public.automation_runs;
create trigger set_automation_runs_updated_at
before update on public.automation_runs
for each row execute function public.set_updated_at();

create index if not exists automation_runs_type_started_idx
  on public.automation_runs (type, started_at desc);

create index if not exists automation_runs_status_started_idx
  on public.automation_runs (status, started_at desc);

create table if not exists public.automation_outputs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.automation_runs(id) on delete cascade,
  type text not null default 'opusclip_clip' check (type in ('opusclip_clip')),
  provider_output_id text not null,
  title text,
  description text,
  hashtags text,
  preview_url text,
  export_url text,
  duration_ms bigint,
  time_ranges jsonb not null default '[]'::jsonb,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (run_id, provider_output_id)
);

create index if not exists automation_outputs_run_created_idx
  on public.automation_outputs (run_id, created_at asc);

alter table public.automation_runs
  drop constraint if exists automation_runs_type_check;

alter table public.automation_runs
  add constraint automation_runs_type_check
  check (type in ('opusclip_video_clipper', 'super_assistant'));

alter table public.automation_outputs
  drop constraint if exists automation_outputs_type_check;

alter table public.automation_outputs
  add constraint automation_outputs_type_check
  check (type in ('opusclip_clip', 'super_assistant_script'));

create table if not exists public.automation_run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.automation_runs(id) on delete cascade,
  type text not null default 'instagram_reel' check (type in ('instagram_reel')),
  position integer not null check (position >= 1 and position <= 6),
  source_url text not null,
  normalized_url text,
  status text not null default 'pending'
    check (status in ('pending', 'extracting', 'transcribing', 'analyzing', 'ready', 'failed')),
  external_id text,
  title text,
  caption text,
  media_url text,
  thumbnail_url text,
  duration_seconds integer,
  metrics jsonb not null default '{}'::jsonb,
  transcript text,
  analysis jsonb,
  error_message text,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (run_id, position)
);

drop trigger if exists set_automation_run_items_updated_at on public.automation_run_items;
create trigger set_automation_run_items_updated_at
before update on public.automation_run_items
for each row execute function public.set_updated_at();

create index if not exists automation_run_items_run_position_idx
  on public.automation_run_items (run_id, position asc);

create index if not exists automation_run_items_status_idx
  on public.automation_run_items (status);

drop table if exists public.spark_messages;
drop table if exists public.spark_threads;

-- ── 9. 20260904040000_add_sync_execution_lock.sql ────────────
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

-- ── 10. 20260904050000_add_script_workflow_columns.sql ───────
create table if not exists public.script_workflow_columns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  position integer not null unique,
  lifecycle text not null default 'active' check (lifecycle in ('active', 'archived')),
  is_default boolean not null default false,
  legacy_status text unique check (legacy_status is null or legacy_status in ('future', 'idea', 'drafting', 'ready', 'created', 'edited', 'scheduled', 'uploaded')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists script_workflow_columns_one_default_idx
  on public.script_workflow_columns (is_default)
  where is_default and lifecycle = 'active';

create index if not exists script_workflow_columns_active_position_idx
  on public.script_workflow_columns (position)
  where lifecycle = 'active';

insert into public.script_workflow_columns (name, position, is_default, legacy_status)
values
  ('Futuro', 100, false, 'future'),
  ('Idea', 200, true, 'idea'),
  ('Redactando', 300, false, 'drafting'),
  ('Listo', 400, false, 'ready'),
  ('Creado', 500, false, 'created'),
  ('Editado', 600, false, 'edited'),
  ('Programado', 700, false, 'scheduled'),
  ('Subido', 800, false, 'uploaded')
on conflict (legacy_status) do nothing;

alter table public.content_scripts
  add column if not exists workflow_column_id uuid references public.script_workflow_columns(id) on delete restrict;

update public.content_scripts as script
set workflow_column_id = workflow_column.id
from public.script_workflow_columns as workflow_column
where workflow_column.legacy_status = script.status
  and script.workflow_column_id is null;

alter table public.content_scripts
  alter column workflow_column_id set not null;

create index if not exists content_scripts_workflow_column_updated_idx
  on public.content_scripts (workflow_column_id, updated_at desc);

drop trigger if exists set_script_workflow_columns_updated_at on public.script_workflow_columns;
create trigger set_script_workflow_columns_updated_at
before update on public.script_workflow_columns
for each row execute function public.set_updated_at();

alter table public.script_workflow_columns enable row level security;
revoke all on public.script_workflow_columns from anon, authenticated;
