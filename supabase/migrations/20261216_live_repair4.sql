-- Live repair 4 — Calm Space (16 Dec 2026, repair3 ke baad recheck).
-- Saboot (recheck2 dobara, 23/30 pass):
--   FAIL khud role STUDENT->PEER / PEER->STUDENT, phone save, bio save,
--   mood save, mood list, admin booking list — sab par
--   "operator does not exist: uuid = text" (42883).
-- Probe: is_admin() RPC theek hai (admin true / student false),
-- admin_list_profiles theek (108), profiles SELECT theek, lekin
-- profiles UPDATE (student khud + admin dono), mood INSERT/SELECT
-- (unfiltered), journal SELECT (unfiltered), book_request SELECT
-- (unfiltered) sab 42883. Journal/mood eq(user_id) par chal jata hai
-- (planner pehle filter laga deta hai), unfiltered par policy ka
-- toota compare saamne aata hai.
-- Kaaran: kuch purani policy/function mein uuid column ka compare
-- auth.uid()::text (text) se hai, ya auth.uid() ka compare text
-- student_id se hai. Repair2/3 ne student_id ko owner column se
-- badla, lekin ::text wala hissa reh gaya:
--   user_id = auth.uid()::text   -> uuid = text, toota hua.
-- Fix: public policy + function mein auth.uid() ke saath owner/id
-- column ka har compare dono taraf ::text karke text-text bana do:
--   user_id::text = auth.uid()::text
-- Column uuid ho ya text, dono mein chalta hai, isliye jo table
-- abhi theek chal rahi hai (messages, notifications, community,
-- schedules, gratitude) woh bhi nahi tootegi.
-- Standalone + idempotent; koi data row delete nahi hota.
-- Repair3 ke BAAD chalana hai.

begin;

-- ---------------------------------------------------------------------
-- 1. Public policies: auth.uid() compare text-text karo.
-- ---------------------------------------------------------------------
do $$
declare
  pol record;
  v_qual text;
  v_check text;
  v_sql text;
  v_cols text :=
    '(id|user_id|profile_id|sender_id|receiver_id|expert_id|peer_id'
    || '|actor_id|student_id|reporter_id|blocked_id|author_id'
    || '|created_by|owner_id|assigned_to|reviewed_by|deleted_by'
    || '|updated_by)';
begin
  for pol in
    select * from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ 'auth\.uid\(\)'
            or coalesce(with_check, '') ~ 'auth\.uid\(\)')
  loop
    v_qual := coalesce(pol.qual, '');
    v_check := coalesce(pol.with_check, '');

    -- col [::text] op auth.uid() [::text]  ->  col::text op auth.uid()::text
    v_qual := regexp_replace(v_qual,
      '(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?\s*(=|<>|!=)\s*auth\.uid\(\)(::text)?',
      '\1::text \5 auth.uid()::text', 'g');
    v_check := regexp_replace(v_check,
      '(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?\s*(=|<>|!=)\s*auth\.uid\(\)(::text)?',
      '\1::text \5 auth.uid()::text', 'g');
    -- auth.uid() [::text] op col [::text]  ->  auth.uid()::text op col::text
    v_qual := regexp_replace(v_qual,
      'auth\.uid\(\)(::text)?\s*(=|<>|!=)\s*(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?',
      'auth.uid()::text \2 \3::text', 'g');
    v_check := regexp_replace(v_check,
      'auth\.uid\(\)(::text)?\s*(=|<>|!=)\s*(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?',
      'auth.uid()::text \2 \3::text', 'g');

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
      raise notice 'live repair4: policy %.% auth compare theek',
        pol.tablename, pol.policyname;
    exception when others then
      raise notice 'live repair4: policy %.% nahi badli: %',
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
-- 2. Functions/triggers: wahi text-text compare.
--    Chalti hui badi functions ko chhodo (booking, delete, login,
--    signup) — unmein ye toota compare saboot se nahi hai.
-- ---------------------------------------------------------------------
do $$
declare
  fn record;
  v_def text;
  v_new text;
  v_cols text :=
    '(id|user_id|profile_id|sender_id|receiver_id|expert_id|peer_id'
    || '|actor_id|student_id|reporter_id|blocked_id|author_id'
    || '|created_by|owner_id|assigned_to|reviewed_by|deleted_by'
    || '|updated_by)';
begin
  for fn in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.prosrc ~ 'auth\.uid\(\)'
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
        '(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?\s*(=|<>|!=)\s*auth\.uid\(\)(::text)?',
        '\1::text \5 auth.uid()::text', 'g');
      v_new := regexp_replace(v_new,
        'auth\.uid\(\)(::text)?\s*(=|<>|!=)\s*(\y([a-z_][a-z0-9_]*\.)?' || v_cols || ')(::text)?',
        'auth.uid()::text \2 \3::text', 'g');
      if v_new <> v_def then
        execute v_new;
        raise notice 'live repair4: function % auth compare theek',
          fn.proname;
      end if;
    exception when others then
      raise notice 'live repair4: function % nahi badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
end $$;

commit;
