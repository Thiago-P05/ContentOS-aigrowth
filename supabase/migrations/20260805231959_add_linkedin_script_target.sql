alter table public.content_scripts
  drop constraint if exists content_scripts_target_platforms_check;

alter table public.content_scripts
  add constraint content_scripts_target_platforms_check
  check (target_platforms <@ array['instagram', 'tiktok', 'youtube', 'linkedin']::text[]);
