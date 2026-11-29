alter table public.workspaces
  add column openrouter_analysis_model text,
  add column openrouter_transcription_model text,
  add constraint workspaces_openrouter_analysis_model_length
    check (openrouter_analysis_model is null or
      (char_length(openrouter_analysis_model) between 1 and 256 and openrouter_analysis_model = btrim(openrouter_analysis_model))),
  add constraint workspaces_openrouter_transcription_model_length
    check (openrouter_transcription_model is null or
      (char_length(openrouter_transcription_model) between 1 and 256 and openrouter_transcription_model = btrim(openrouter_transcription_model)));

-- Keep existing server privileges intact; browser roles cannot update these columns.
revoke update (openrouter_analysis_model, openrouter_transcription_model)
  on public.workspaces from public, anon, authenticated;
grant select (openrouter_analysis_model, openrouter_transcription_model),
      update (openrouter_analysis_model, openrouter_transcription_model)
  on public.workspaces to service_role;
