alter table public.content_scripts
  alter column workflow_column_id drop not null,
  drop constraint if exists content_scripts_workflow_column_id_fkey;

alter table public.content_scripts
  add constraint content_scripts_workflow_column_id_fkey
  foreign key (workflow_column_id)
  references public.script_workflow_columns(id) on delete set null;
