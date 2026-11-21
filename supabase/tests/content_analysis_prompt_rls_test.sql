begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.content_analysis_prompt'::regclass),
  'RLS está habilitado'
);
select ok(
  not has_table_privilege('anon', 'public.content_analysis_prompt', 'select,insert,update,delete,truncate,references,trigger'),
  'anon no tiene privilegios efectivos'
);
select ok(
  not has_table_privilege('authenticated', 'public.content_analysis_prompt', 'select,insert,update,delete,truncate,references,trigger'),
  'authenticated no tiene privilegios efectivos'
);
delete from public.content_analysis_prompt where id = 1; -- El rollback conserva cualquier configuración local.

set local role anon;
select throws_ok('select * from public.content_analysis_prompt', '42501', null, 'anon no puede leer');
set local role authenticated;
select throws_ok('select * from public.content_analysis_prompt', '42501', null, 'authenticated no puede leer');

set local role service_role;
select is_empty('select prompt from public.content_analysis_prompt where id = 1', 'puede leer sin fila inicial');
select results_eq(
  $$insert into public.content_analysis_prompt (id, prompt) values (1, 'Personalizado') returning prompt$$,
  array['Personalizado'], 'puede guardar el texto'
);
select results_eq(
  'select prompt from public.content_analysis_prompt where id = 1',
  array['Personalizado'], 'puede leer el override'
);
select results_eq(
  $$insert into public.content_analysis_prompt (id, prompt) values (1, null)
    on conflict (id) do update set prompt = excluded.prompt returning prompt$$,
  array[null::text], 'puede restaurar el default con un upsert de null'
);
select results_eq(
  'select prompt from public.content_analysis_prompt where id = 1',
  array[null::text], 'el reset deja el singleton con null'
);
select throws_ok(
  'insert into public.content_analysis_prompt (id, prompt) values (2, null)',
  '23514', null, 'restringe la configuración al singleton'
);
select throws_ok(
  $$update public.content_analysis_prompt set prompt = E' \n' where id = 1$$,
  '23514', null, 'rechaza texto en blanco'
);
select throws_ok(
  $$update public.content_analysis_prompt set prompt = repeat('x', 4001) where id = 1$$,
  '23514', null, 'rechaza texto demasiado largo'
);
select throws_ok(
  'delete from public.content_analysis_prompt where id = 1',
  '42501', null, 'service_role no necesita DELETE para restaurar'
);

select * from finish();
rollback;
