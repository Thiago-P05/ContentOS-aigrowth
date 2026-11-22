create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null check (name = regexp_replace(name, '^[[:space:]]+|[[:space:]]+$', '', 'g') and char_length(name) between 1 and 80),
  logo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index workspaces_owner_id_idx on public.workspaces (owner_id);
alter table public.workspaces enable row level security;
revoke all on public.workspaces from public, anon, authenticated;
grant select on public.workspaces to authenticated;
grant insert (owner_id, name) on public.workspaces to authenticated;

create policy "owners read workspaces" on public.workspaces
  for select to authenticated using ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy "owners create workspaces" on public.workspaces
  for insert to authenticated with check ((select auth.uid()) = owner_id and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
