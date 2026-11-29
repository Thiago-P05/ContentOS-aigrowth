insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-logos',
  'workspace-logos',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

alter table public.workspaces
  add constraint workspaces_logo_path_canonical
  check (logo_path is null or logo_path = id::text || '/logo');

-- The previous migration grants only SELECT and INSERT (owner_id, name).
-- Table and column privileges are separate in Postgres.
revoke update on public.workspaces from public, anon, authenticated;
revoke update (logo_path) on public.workspaces from public, anon, authenticated;

-- Explicit Data API privileges for the server-only, owner-filtered logo update.
revoke all on public.workspaces from service_role;
grant select (id, owner_id), update (logo_path, updated_at)
  on public.workspaces to service_role;
