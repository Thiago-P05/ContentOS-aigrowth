alter table public.content_items
  add column if not exists content_format text;
