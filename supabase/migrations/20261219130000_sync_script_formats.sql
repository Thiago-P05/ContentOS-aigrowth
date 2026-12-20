-- Run as one transaction. Existing nonempty formats have unknown origin:
-- treat them as manual until the owner explicitly opts back in.
lock table public.content_scripts, public.content_items, public.content_item_scripts
  in share row exclusive mode;

alter table public.content_items add column if not exists inherited_format text;

create or replace function public.normalized_script_format(value text)
returns text language sql immutable strict security invoker set search_path = ''
as $$
  select nullif(left(btrim(regexp_replace(value, '[[:space:]]+', ' ', 'g')), 100), '');
$$;

-- A manual edit breaks inheritance. Clearing an override resumes inheritance
-- from the current link, not from a potentially stale browser value.
create or replace function public.resolve_content_format_edit()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if public.normalized_script_format(new.content_format) is null then
    select public.normalized_script_format(s.format) into new.content_format
      from public.content_item_scripts l join public.content_scripts s on s.id = l.script_id
      where l.content_item_id = new.id;
    new.inherited_format := new.content_format;
  elsif new.content_format is distinct from new.inherited_format then
    new.inherited_format := null;
  end if;
  return new;
end;
$$;

drop trigger if exists resolve_content_format_edit on public.content_items;
create trigger resolve_content_format_edit before update of content_format on public.content_items
for each row execute function public.resolve_content_format_edit();

-- Replace the previous snapshot trigger. Never overwrite a manual format.
create or replace function public.copy_linked_script_format()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  value text;
begin
  if tg_op = 'UPDATE' and old.script_id = new.script_id and old.content_item_id = new.content_item_id then
    return new;
  end if;
  select public.normalized_script_format(s.format) into value from public.content_scripts s where s.id = new.script_id;
  if value is not null then
    update public.content_items i set content_format = value, inherited_format = value
      where i.id = new.content_item_id
        and (public.normalized_script_format(i.content_format) is null or i.content_format = i.inherited_format);
  end if;
  return new;
end;
$$;

drop trigger if exists copy_linked_script_format on public.content_item_scripts;
create trigger copy_linked_script_format after insert or update of script_id, content_item_id on public.content_item_scripts
for each row execute function public.copy_linked_script_format();

create or replace function public.sync_script_format()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  value text := public.normalized_script_format(new.format);
begin
  if value is not null then
    update public.content_items i set content_format = value, inherited_format = value
      from public.content_item_scripts l
      where l.script_id = new.id and l.content_item_id = i.id
        and (public.normalized_script_format(i.content_format) is null or i.content_format = i.inherited_format)
        and i.content_format is distinct from value;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_script_format on public.content_scripts;
create trigger sync_script_format after update of format on public.content_scripts
for each row when (old.format is distinct from new.format)
execute function public.sync_script_format();

revoke all on function public.normalized_script_format(text), public.resolve_content_format_edit(),
  public.copy_linked_script_format(), public.sync_script_format() from public, anon, authenticated;
grant execute on function public.normalized_script_format(text), public.resolve_content_format_edit(),
  public.copy_linked_script_format(), public.sync_script_format() to service_role;

update public.content_items i
set content_format = public.normalized_script_format(s.format),
    inherited_format = public.normalized_script_format(s.format)
from public.content_item_scripts l join public.content_scripts s on s.id = l.script_id
where i.id = l.content_item_id
  and public.normalized_script_format(i.content_format) is null
  and public.normalized_script_format(s.format) is not null;
