create table if not exists public.content_scripts (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Sin titulo',
  document jsonb not null default '{"blocks":[{"id":"block-initial","type":"paragraph","content":""}]}'::jsonb,
  status text not null default 'idea'
    check (status in ('future', 'idea', 'drafting', 'ready', 'created', 'edited', 'scheduled', 'uploaded')),
  format text,
  scheduled_at timestamptz,
  target_platforms text[] not null default '{}'::text[]
    check (target_platforms <@ array['instagram', 'tiktok', 'youtube']::text[]),
  target_connection_ids uuid[] not null default '{}'::uuid[],
  creator_kind text not null default 'manual' check (creator_kind in ('manual', 'agent')),
  creator_name text,
  creator_agent_id text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists content_scripts_status_updated_idx
  on public.content_scripts (status, updated_at desc);
create index if not exists content_scripts_scheduled_at_idx
  on public.content_scripts (scheduled_at asc)
  where scheduled_at is not null;
create index if not exists content_scripts_target_platforms_idx
  on public.content_scripts using gin (target_platforms);
create index if not exists content_scripts_target_connections_idx
  on public.content_scripts using gin (target_connection_ids);

drop trigger if exists set_content_scripts_updated_at on public.content_scripts;
create trigger set_content_scripts_updated_at
before update on public.content_scripts
for each row execute function public.set_updated_at();

alter table public.content_scripts enable row level security;
revoke all on public.content_scripts from anon, authenticated;
