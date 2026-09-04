alter table public.content_scripts
  add column if not exists source_content_item_id uuid
  references public.content_items(id) on delete set null;

create index if not exists content_scripts_source_content_item_idx
  on public.content_scripts (source_content_item_id)
  where source_content_item_id is not null;
