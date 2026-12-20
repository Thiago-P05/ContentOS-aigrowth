begin;
do $$
declare
  piece uuid := gen_random_uuid();
  other_piece uuid := gen_random_uuid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  blank uuid := gen_random_uuid();
begin
  insert into public.content_items(id, platform, external_id, published_at, content_format)
    values (piece, 'instagram', piece::text, now(), null),
           (other_piece, 'instagram', other_piece::text, now(), null);
  insert into public.content_scripts(id, format)
    values (a, '  Talking   head '), (b, 'Animación'), (blank, '  ');
  perform public.replace_content_script_association(piece, a, null);
  perform public.replace_content_script_association(other_piece, a, null);
  if (select count(*) from public.content_items where id in (piece, other_piece) and content_format = 'Talking head') <> 2 then
    raise exception 'initial format copy failed';
  end if;
  perform public.replace_content_script_association(piece, b, a);
  if (select content_format from public.content_items where id = piece) is distinct from 'Animación' then
    raise exception 'replacement failed';
  end if;
  update public.content_items set content_format = 'Manual' where id = piece;
  update public.content_scripts set format = 'Pantalla' where id = b;
  update public.content_scripts set format = 'Video y pantalla' where id = a;
  if (select content_format from public.content_items where id = other_piece) is distinct from 'Video y pantalla' then
    raise exception 'format did not sync';
  end if;
  perform public.replace_content_script_association(piece, b, b);
  perform public.replace_content_script_association(piece, blank, b);
  perform public.replace_content_script_association(piece, null, blank);
  if (select content_format from public.content_items where id = piece) is distinct from 'Manual'
    or (select content_format from public.content_items where id = other_piece) is distinct from 'Video y pantalla' then
    raise exception 'lost manual edit or changed another publication';
  end if;
  perform public.replace_content_script_association(piece, a, null);
  if (select content_format from public.content_items where id = piece) is distinct from 'Manual' then
    raise exception 'manual format overwritten on relink';
  end if;
  update public.content_items set content_format = null where id = piece;
  if (select content_format from public.content_items where id = piece) is distinct from 'Video y pantalla' then
    raise exception 'failed to resume inheritance';
  end if;
  update public.content_scripts set format = 'Animación' where id = a;
  if (select count(*) from public.content_items where id in (piece, other_piece) and content_format = 'Animación') <> 2 then
    raise exception 'resumed inheritance did not update both pieces';
  end if;
end;
$$;
rollback;
