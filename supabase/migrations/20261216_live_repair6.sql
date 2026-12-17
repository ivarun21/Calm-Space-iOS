-- Live repair 6 — Calm Space (16 Dec 2026, repair5 ke baad recheck).
-- Saboot (full check dobara): reply quote, announcement create/edit,
-- help/SOS save + peer/expert se chhupa, report, community post,
-- gratitude, expert+peer booking, booking cancel, login guard,
-- signup ADMIN->STUDENT — sab PASS. Ab bhi FAIL (42883 uuid = text):
-- profiles UPDATE (bio/phone/role switch), mood INSERT + unfiltered
-- SELECT, journal unfiltered SELECT, book_request unfiltered SELECT.
-- Kaaran: repair5 ka regex parenthesized cast form miss kar gaya:
--   (( SELECT auth.uid() AS uid) = (user_id)::text)
--   (auth.uid() = (profiles.id)::text)
--   (user_id = (( SELECT auth.uid() AS uid))::text)
-- Fix: pehle (col)::text / (auth.uid())::text ke paren hatao, phir
-- har auth.uid compare dono taraf ::text. Regex sample forms par
-- local test kiya gaya hai. Standalone + idempotent, data delete nahi.
-- Repair5 ke BAAD chalana hai.

begin;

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
    -- (auth.uid())::text -> auth.uid()::text ; (auth.uid()) -> auth.uid()
    v_qual := regexp_replace(v_qual,
      '\(\s*auth\.uid\(\)\s*\)(::(text|uuid))',
      'auth.uid()::\2', 'gi');
    v_check := regexp_replace(v_check,
      '\(\s*auth\.uid\(\)\s*\)(::(text|uuid))',
      'auth.uid()::\2', 'gi');
    v_qual := regexp_replace(v_qual,
      '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
    v_check := regexp_replace(v_check,
      '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
    -- (user_id)::text -> user_id::text ; (profiles.id)::uuid -> profiles.id::uuid
    v_qual := regexp_replace(v_qual,
      '\(\s*([a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?)\s*\)(::(text|uuid))',
      '\1::\4', 'gi');
    v_check := regexp_replace(v_check,
      '\(\s*([a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?)\s*\)(::(text|uuid))',
      '\1::\4', 'gi');

    -- col op auth.uid() -> col::text op auth.uid()::text
    v_qual := regexp_replace(v_qual,
      '\y(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
      '\1::text \5 auth.uid()::text', 'gi');
    v_check := regexp_replace(v_check,
      '\y(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
      '\1::text \5 auth.uid()::text', 'gi');
    -- auth.uid() op col -> auth.uid()::text op col::text
    v_qual := regexp_replace(v_qual,
      'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
      'auth.uid()::text \3 \4::text', 'gi');
    v_check := regexp_replace(v_check,
      'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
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
      raise notice 'live repair6: policy %.% auth compare theek',
        pol.tablename, pol.policyname;
    exception when others then
      -- Sub-block rollback se original policy wapas aa jati hai.
      raise notice 'live repair6: policy %.% nahi badli: %',
        pol.tablename, pol.policyname, sqlerrm;
    end;
  end loop;
end $$;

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
        '\(\s*auth\.uid\(\)\s*\)(::(text|uuid))',
        'auth.uid()::\2', 'gi');
      v_new := regexp_replace(v_new,
        '\(\s*auth\.uid\(\)\s*\)', 'auth.uid()', 'gi');
      v_new := regexp_replace(v_new,
        '\(\s*([a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?)\s*\)(::(text|uuid))',
        '\1::\4', 'gi');
      v_new := regexp_replace(v_new,
        '\y(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*auth\.uid\(\)(::(text|uuid))?',
        '\1::text \5 auth.uid()::text', 'gi');
      v_new := regexp_replace(v_new,
        'auth\.uid\(\)(::(text|uuid))?\s*(=|<>|!=|is distinct from|is not distinct from)\s*(([a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)(::(text|uuid))?',
        'auth.uid()::text \3 \4::text', 'gi');
      if v_new <> v_def then
        execute v_new;
        raise notice 'live repair6: function % auth compare theek',
          fn.proname;
      end if;
    exception when others then
      raise notice 'live repair6: function % nahi badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
end $$;

commit;
