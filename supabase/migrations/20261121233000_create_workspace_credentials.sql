create table public.workspace_credentials (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null check (key in (
    'INSTAGRAM_CLIENT_ID', 'INSTAGRAM_CLIENT_SECRET', 'INSTAGRAM_ACCESS_TOKEN', 'INSTAGRAM_USER_ID',
    'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET',
    'OPENROUTER_API_KEY_ANALYSIS', 'OPENROUTER_API_KEY_TRANSCRIPTION',
    'OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA', 'OPENROUTER_API_KEY'
  )),
  ciphertext text not null check (length(ciphertext) between 1 and 16384),
  primary key (workspace_id, key)
);

alter table public.workspace_credentials enable row level security;
revoke all on public.workspace_credentials from public, anon, authenticated, service_role;
grant select, insert, update on public.workspace_credentials to service_role;
