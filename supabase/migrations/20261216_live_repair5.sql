-- Live repair 5 — Calm Space (16 Dec 2026, repair4 ke baad recheck).
-- Saboot (recheck2 dobara, 23/30 pass): role STUDENT->PEER /
-- PEER->STUDENT, phone save, bio save, mood save/list, admin booking
-- list ab bhi "operator does not exist: uuid = text" (42883).
-- Probe: profiles UPDATE, mood INSERT/SELECT (unfiltered), journal
-- SELECT (unfiltered), book_request SELECT (unfiltered) 42883;
-- messages/notifications/community/schedules/gratitude theek.
-- Kaaran: warnings cleanup (20261215) ne har policy mein auth.uid()
-- ko (select auth.uid()) bana diya tha (auth RLS initplan fix).
-- pg_policies usko aise dikhata hai:
--   (( SELECT auth.uid() AS uid) = user_id)
--   (user_id = (( SELECT auth.uid() AS uid))::text)
-- Repair4 ka regex sirf seedha "col = auth.uid()" / "auth.uid() = col"
-- pakadta tha, SELECT-wrapped form match hi nahi hua, isliye woh
-- policies waise ki waisi reh gayi aur uuid = text error bacha raha.
-- Fix: pehle SELECT-wrapped auth.uid ko seedha auth.uid() banao,
-- phir auth.uid() ke saath har id compare dono taraf ::text karke
-- text-text bana do. Column uuid ho ya text, dono mein chalta hai.
-- Standalone + idempotent; koi data row delete nahi hota.
-- Repair4 ke BAAD chalana hai.

begin;

-- ---------------------------------------------------------------------
-- 1. Public policies: SELECT-wrapped auth.uid normalize + text compare.
-- ---------------------------------------------------------------------
do $$
declare
  pol record;
  v_qual text;
  v_check text;
  v_sql text;
begin
  for pol in
    select * from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~* 'auth\.uid\(\)'
            or coalesce(with_check, '') ~* 'auth\.uid\(\)')
  loop
    v_qual := coalesce(pol.qual, '');
    v_check := coalesce(pol.with_check, '');

    -- (( SELECT auth.uid() AS uid) ...) -> (auth.uid() ...)
    v_qual := regexp_replace(v_qual,
      '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)',
      'auth.uid()', 'gi');
    v_check := regexp_replace(v_check,
      '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)',
      'auth.uid()', 'gi');
    -- (auth.uid())::text -> auth.uid()::text
    v_qual := regexp_replace(v_qual,
      '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
    v_check := regexp_replace(v_check,
      '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');

    -- col = auth.uid()  ->  col::text = auth.uid()::text
    v_qual := regexp_replace(v_qual,
      '(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
      '\1::text \5 auth.uid()::text', 'gi');
    v_check := regexp_replace(v_check,
      '(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
      '\1::text \5 auth.uid()::text', 'gi');
    -- auth.uid() = col  ->  auth.uid()::text = col::text
    v_qual := regexp_replace(v_qual,
      'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
      'auth.uid()::text \3 \4::text', 'gi');
    v_check := regexp_replace(v_check,
      'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
      'auth.uid()::text \3 \4::text', 'gi');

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
      raise notice 'live repair5: policy %.% auth compare theek',
        pol.tablename, pol.policyname;
    exception when others then
      raise notice 'live repair5: policy %.% nahi badli: %',
        pol.tablename, pol.policyname, sqlerrm;
      begin
        v_sql := format('create policy %I on public.%I as %s for %s to %s',
          pol.policyname, pol.tablename, lower(pol.permissive),
          lower(pol.cmd), array_to_string(pol.roles, ', '));
        if coalesce(pol.qual, '') <> '' then
          v_sql := v_sql || format(' using (%s)', pol.qual);
        end if;
        if coalesce(pol.with_check, '') <> '' then
          v_sql := v_sql || format(' with check (%s)', pol.with_check);
        end if;
        execute v_sql;
      exception when others then null;
      end;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Functions: wahi normalize + text compare (helper functions ke
--    andar ka toota compare bhi theek ho jaye).
-- ---------------------------------------------------------------------
do $$
declare
  fn record;
  v_def text;
  v_new text;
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
         'login_blocked_until', 'login_block_status',
         'record_login_attempt', 'delete_my_account',
         'cleanup_user_rows', 'book_session_as_student',
         'get_login_email', 'check_phone_exists',
         'check_registration_exists', 'check_username_exists')
  loop
    begin
      v_def := pg_get_functiondef(fn.oid);
      v_new := v_def;
      v_new := regexp_replace(v_new,
        '\(\s*select\s+auth\.uid\(\)(\s+as\s+uid)?\s*\)',
        'auth.uid()', 'gi');
      v_new := regexp_replace(v_new,
        '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
      v_new := regexp_replace(v_new,
        '(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
        '\1::text \5 auth.uid()::text', 'gi');
      v_new := regexp_replace(v_new,
        'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(\y([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
        'auth.uid()::text \3 \4::text', 'gi');
      if v_new <> v_def then
        execute v_new;
        raise notice 'live repair5: function % auth compare theek',
          fn.proname;
      end if;
    exception when others then
      raise notice 'live repair5: function % nahi badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
end $$;

commit;
