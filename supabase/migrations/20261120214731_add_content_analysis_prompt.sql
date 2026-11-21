create table public.content_analysis_prompt (
  id smallint primary key check (id = 1),
  prompt text check (char_length(prompt) between 1 and 4000 and prompt ~ '[^[:space:]]')
);

alter table public.content_analysis_prompt enable row level security;

-- No client policies. The server's service_role bypasses RLS but needs explicit grants.
revoke all on table public.content_analysis_prompt from public, anon, authenticated, service_role;
grant select, insert, update on table public.content_analysis_prompt to service_role;
