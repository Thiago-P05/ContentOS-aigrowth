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
