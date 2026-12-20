-- Snapshot at link time, including links created from scripts or MCP.
-- Later manual edits, unlinks and existing publications are left alone.
create or replace function public.copy_linked_script_format()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_format text;
begin
  if tg_op = 'UPDATE' and old.script_id = new.script_id
     and old.content_item_id = new.content_item_id then
    return new;
  end if;

  select left(btrim(regexp_replace(s.format, '[[:space:]]+', ' ', 'g')), 100)
    into v_format
    from public.content_scripts s
    where s.id = new.script_id;

  if v_format <> '' then
    update public.content_items
       set content_format = v_format
     where id = new.content_item_id and content_format is distinct from v_format;
  end if;
  return new;
end;
$$;

revoke all on function public.copy_linked_script_format() from public, anon, authenticated;
grant execute on function public.copy_linked_script_format() to service_role;

drop trigger if exists copy_linked_script_format on public.content_item_scripts;
create trigger copy_linked_script_format
after insert or update of script_id, content_item_id on public.content_item_scripts
for each row execute function public.copy_linked_script_format();
