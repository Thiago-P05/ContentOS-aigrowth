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
    values (piece, 'instagram', piece::text, now(), 'Manual'),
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
  perform public.replace_content_script_association(piece, b, b);
  perform public.replace_content_script_association(piece, blank, b);
  perform public.replace_content_script_association(piece, null, blank);
  if (select content_format from public.content_items where id = piece) is distinct from 'Manual'
    or (select content_format from public.content_items where id = other_piece) is distinct from 'Talking head' then
    raise exception 'lost manual edit or changed another publication';
  end if;
end;
$$;
rollback;
