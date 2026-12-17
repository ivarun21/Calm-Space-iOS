-- Live repair 7 — Calm Space (16 Dec 2026, repair6 ke baad recheck).
-- Saboot (repair6 live + wannabe.567409 ADMIN, 27/44 + probe):
-- PASS: admin login/type, SOS save+admin read+deactivate, report save
-- + admin status reviewed, expert slots, booking RPC (app-shape
-- p_type=EXPERT), admin booking cancel (eq id), admin announcement
-- create/edit-expert/delete, admin_list_profiles, admin chat/mood
-- privacy, journal save.
-- FAIL ab bhi 42883 uuid = text: profiles UPDATE (bio/name/role,
-- admin ka bhi), mood INSERT + unfiltered SELECT, journal unfiltered
-- SELECT, book_request unfiltered SELECT (student/expert/admin).
-- Eq-filter select chal jata hai (mood/journal/book eq own OK) —
-- matlab kuch permissive policy/function compare ab bhi aisi form
-- mein hai jo repair6 regex miss kar gaya, jaise:
--   (auth.uid()::text = (profiles.id))     -- paren col, bina cast
--   ((user_id)) = auth.uid()::text         -- double paren col
--   (user_id::uuid) = auth.uid()           -- paren ke andar cast
--   "user_id" = auth.uid()                 -- quoted identifier
--   auth.uid() = any (participant_ids)     -- ANY form
-- Fix: normalize function loop mein chalti hai — paren-col sirf
-- compare ke paas hatao (function argument nahi todega), quoted
-- ident, varchar/uuid cast -> text, ANY cast, phir dono taraf
-- ::text. Create fail ho to warning + original policy wapas.
-- Saath mein help INSERT: signed-in RLS violation, anon ko table
-- permission hi nahi — grant + explicit insert policy (sender
-- sirf khud ya null, bind trigger bhi hai). Standalone, idempotent,
-- data delete nahi. Repair6 ke BAAD chalana hai.

begin;

create or replace function public.normalize_auth_compare(p text)
returns text
language plpgsql immutable
as $$
declare
  v text := coalesce(p, '');
  i integer;
begin
  for i in 1..4 loop
    -- (( SELECT auth.uid() AS uid))::cast / (select auth.uid()) -> auth.uid()
    v := regexp_replace(v,
      '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)(::(text|uuid|varchar|character varying))?',
      'auth.uid()', 'gi');
    -- (auth.uid())::cast -> auth.uid()::text ; (auth.uid()) -> auth.uid()
    v := regexp_replace(v,
      '\(\s*auth\.uid\(\)\s*\)(::(text|uuid|varchar|character varying))',
      'auth.uid()::text', 'gi');
    v := regexp_replace(v,
      '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
    -- auth.uid()::uuid/varchar -> auth.uid()::text
    v := regexp_replace(v,
      'auth\.uid\(\)::(uuid|varchar|character varying)',
      'auth.uid()::text', 'gi');
    -- ((col))::cast / (col)::cast / (col::cast) -> col::text
    v := regexp_replace(v,
      '\(\s*\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)\s*\)(::(text|uuid|varchar|character varying))',
      '\1\2::text', 'gi');
    v := regexp_replace(v,
      '\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)(::(text|uuid|varchar|character varying))',
      '\1\2::text', 'gi');
    v := regexp_replace(v,
      '\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?::(text|uuid|varchar|character varying)\s*\)',
      '\1\2::text', 'gi');
    -- paren-col compare ke paas: (col) = ... / ... = (col)
    v := regexp_replace(v,
      '\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)\s*(=|<>|!=|is distinct from|is not distinct from)',
      '\1\2 \4', 'gi');
    v := regexp_replace(v,
      '(=|<>|!=|is distinct from|is not distinct from)\s*\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)',
      '\1 \2\3', 'gi');
    -- col::uuid/varchar compare mein -> col::text (auth ke aas-paas hi)
    v := regexp_replace(v,
      '\y(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)::(uuid|varchar|character varying)(\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\))',
      '\1::text\4', 'gi');
    v := regexp_replace(v,
      '(auth\.uid\(\)(::text)?\s*(=|<>|!=|is distinct from|is not distinct from)\s*)(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)::(uuid|varchar|character varying)',
      '\1\4::text', 'gi');
    -- ANY form: auth.uid() = any (col) -> dono text
    v := regexp_replace(v,
      'auth\.uid\(\)(::text)?\s*=\s*any\s*\(\s*(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)\s*\)',
      'auth.uid()::text = any (\2::text[])', 'gi');
    -- double paren col compare ke paas: ((col)) = ... / ... = ((col))
    v := regexp_replace(v,
      '\(\s*\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)\s*\)\s*(=|<>|!=|is distinct from|is not distinct from)',
      '\1\2 \4', 'gi');
    v := regexp_replace(v,
      '(=|<>|!=|is distinct from|is not distinct from)\s*\(\s*\(\s*"?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?\s*\)\s*\)',
      '\1 \2\3', 'gi');
    -- col op auth.uid() -> col::text op auth.uid()::text (quoted ident bhi)
    v := regexp_replace(v,
      '(^|[^a-z0-9_."])("?([a-z_][a-z0-9_]*)"?(\."?([a-z_][a-z0-9_]*)"?)?)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
      '\1\3\4::text \8 auth.uid()::text', 'gi');
    -- auth.uid() op col -> auth.uid()::text op col::text (any chhodo)
    v := regexp_replace(v,
      'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(?!any\y)("|)([a-z_][a-z0-9_]*)\4(\."?([a-z_][a-z0-9_]*)"?)?(::(text|uuid))?',
      'auth.uid()::text \3 \5\6::text', 'gi');
  end loop;
  return v;
end;
$$;
revoke all on function public.normalize_auth_compare(text)
  from public, anon, authenticated;

do $$
declare
  pol record;
  v_qual text;
  v_check text;
  v_sql text;
  v_changed integer := 0;
  v_failed integer := 0;
begin
  for pol in
    select * from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~* 'auth\.uid\(\)'
            or coalesce(with_check, '') ~* 'auth\.uid\(\)')
  loop
    v_qual := public.normalize_auth_compare(coalesce(pol.qual, ''));
    v_check := public.normalize_auth_compare(coalesce(pol.with_check, ''));
    if v_qual = coalesce(pol.qual, '')
       and v_check = coalesce(pol.with_check, '') then
      continue;
    end if;
    begin
      execute format('drop policy %I on public.%I',
                     pol.policyname, pol.tablename);
      v_sql := format('create policy %I on public.%I as %s for %s to %s',
        pol.policyname, pol.tablename, lower(pol.permissive),
        lower(pol.cmd), array_to_string(pol.roles, ', '));
      if v_qual <> '' then
        v_sql := v_sql || format(' using (%s)', v_qual);
      end if;
      if v_check <> '' then
        v_sql := v_sql || format(' with check (%s)', v_check);
      end if;
      execute v_sql;
      v_changed := v_changed + 1;
      raise notice 'live repair7: policy %.% theek',
        pol.tablename, pol.policyname;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'live repair7: policy %.% NAHI badli: % | qual=% | check=%',
        pol.tablename, pol.policyname, sqlerrm, v_qual, v_check;
    end;
  end loop;
  raise notice 'live repair7 policies: changed=% failed=%',
    v_changed, v_failed;
end $$;

do $$
declare
  fn record;
  v_def text;
  v_new text;
  v_changed integer := 0;
  v_failed integer := 0;
begin
  for fn in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.prosrc ~* 'auth\.uid\(\)'
       and p.proname not in (
         'handle_new_user', 'normalize_course_value',
         'normalize_auth_compare',
         'login_blocked_until', 'login_block_status',
         'record_login_attempt', 'delete_my_account',
         'cleanup_user_rows', 'book_session_as_student',
         'get_login_email', 'check_phone_exists',
         'check_registration_exists', 'check_username_exists')
  loop
    begin
      v_def := pg_get_functiondef(fn.oid);
      v_new := public.normalize_auth_compare(v_def);
      if v_new <> v_def then
        execute v_new;
        v_changed := v_changed + 1;
        raise notice 'live repair7: function % theek', fn.proname;
      end if;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'live repair7: function % NAHI badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
  raise notice 'live repair7 functions: changed=% failed=%',
    v_changed, v_failed;
end $$;

-- Help insert: anon grant + explicit policy. Sender sirf khud ya
-- null (spoof band); bind_help_sender trigger bhi sender bandhta hai.
do $$
begin
  grant insert on table public.help to anon, authenticated;
  drop policy if exists help_insert_anyone on public.help;
  create policy help_insert_anyone on public.help
    as permissive for insert to anon, authenticated
    with check (
      message is not null
      and char_length(btrim(message)) between 1 and 2000
      and (sender_id is null
           or sender_id::text = auth.uid()::text)
    );
exception when others then
  raise warning 'live repair7: help insert policy nahi bani: %', sqlerrm;
end $$;

commit;
