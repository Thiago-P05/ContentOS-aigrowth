drop index if exists public.content_scripts_source_content_item_idx;

create unique index if not exists content_scripts_source_content_item_unique_idx
  on public.content_scripts (source_content_item_id)
  where source_content_item_id is not null;
