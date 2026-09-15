create or replace function public.replace_content_script_association(
  p_content_item_id uuid,
  p_script_id uuid,
  p_expected_current_script_id uuid
)
returns table(previous_script_id uuid, script_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_script_id uuid;
  v_script_source_content_item_id uuid;
begin
  perform 1
  from public.content_items
  where id = p_content_item_id
  for update;

  if not found then
    raise exception using errcode = '23503', message = 'content item not found';
  end if;

  select id
  into v_current_script_id
  from public.content_scripts
  where source_content_item_id = p_content_item_id
  for update;

  if v_current_script_id is distinct from p_expected_current_script_id then
    raise exception using errcode = 'P0001', message = 'content script association conflict';
  end if;

  if p_script_id is not null then
    select source_content_item_id
    into v_script_source_content_item_id
    from public.content_scripts
    where id = p_script_id
    for update;

    if not found then
      raise exception using errcode = '23503', message = 'content script not found';
    end if;

    if v_script_source_content_item_id is not null
      and v_script_source_content_item_id is distinct from p_content_item_id then
      update public.content_scripts
      set source_content_item_id = null
      where id = p_script_id;
    end if;
  end if;

  if v_current_script_id is not null and v_current_script_id is distinct from p_script_id then
    update public.content_scripts
    set source_content_item_id = null
    where id = v_current_script_id;
  end if;

  if p_script_id is not null and p_script_id is distinct from v_current_script_id then
    update public.content_scripts
    set source_content_item_id = p_content_item_id
    where id = p_script_id;
  end if;

  return query select v_current_script_id, p_script_id;
end;
$$;

revoke all on function public.replace_content_script_association(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.replace_content_script_association(uuid, uuid, uuid) to service_role;
