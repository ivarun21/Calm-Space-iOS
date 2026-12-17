-- Warnings zero attempt — Calm Space.
-- Bachi warnings ka surakshit hissa:
-- 1. Multiple permissive policies (performance): ek hi table, ek hi
--    command, ek hi role-set wali permissive policies ko OR se jod
--    kar ek policy bana di jati hai. Permissive policies ka matlab
--    hi OR hota hai, isliye shartein bilkul waisi rehti hain.
--    Alag role-set ya ALL-command wali policies nahi chhedi jatin.
-- 2. purge_old_activity_logs: client ab ise nahi bulata (retention
--    log trigger + cron se hota hai), isliye signed-in execute band.
-- 3. book_session_as_student ka purana overload (p_session_type
--    wala) client istemaal nahi karta, uska execute band.
-- Zaroori RPC (login email, register checks, delete, booking) aur
-- policy helpers (is_admin aadi) jaan-bujh kar khule rehte hain:
-- band karne se login/register/booking/delete aur RLS policy
-- jaanch toot jayegi. Unki advisor warning rehna tay hai.
-- Standalone + idempotent; koi data row nahi chhuta.

begin;

-- 1. Multiple permissive policies merge (same table/cmd/roles).
do $$
declare
  grp record;
  pol record;
  v_qual text;
  v_check text;
  v_name text;
  v_stmt text;
begin
  for grp in
    select schemaname, tablename, cmd, roles
      from pg_policies
     where schemaname = 'public'
       and permissive = 'PERMISSIVE'
       and cmd in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
     group by schemaname, tablename, cmd, roles
    having count(*) > 1
  loop
    begin
      select string_agg('(' || coalesce(qual, 'true') || ')', ' or '),
             string_agg(
               '(' || coalesce(with_check, qual, 'true') || ')', ' or ')
        into v_qual, v_check
        from pg_policies
       where schemaname = grp.schemaname
         and tablename = grp.tablename
         and cmd = grp.cmd
         and roles = grp.roles
         and permissive = 'PERMISSIVE';

      v_name := left(
        grp.tablename || '_' || lower(grp.cmd) || '_merged_'
          || substr(md5(array_to_string(grp.roles, ',')), 1, 6), 63);

      for pol in
        select policyname from pg_policies
         where schemaname = grp.schemaname
           and tablename = grp.tablename
           and cmd = grp.cmd
           and roles = grp.roles
           and permissive = 'PERMISSIVE'
      loop
        execute format('drop policy if exists %I on %I.%I',
                       pol.policyname, grp.schemaname, grp.tablename);
      end loop;

      v_stmt := format('create policy %I on %I.%I for %s to %s',
                       v_name, grp.schemaname, grp.tablename,
                       lower(grp.cmd), array_to_string(grp.roles, ', '));
      if grp.cmd in ('SELECT', 'UPDATE', 'DELETE') then
        v_stmt := v_stmt || ' using (' || v_qual || ')';
      end if;
      if grp.cmd in ('INSERT', 'UPDATE') then
        v_stmt := v_stmt || ' with check (' || v_check || ')';
      end if;
      execute v_stmt;
    exception when others then
      -- Ek group fail ho to uski purani policies wapas aa jati hain
      -- (sub-block rollback), baaki group aage badhte hain.
      raise notice 'policy merge skipped for %.% %: %',
        grp.schemaname, grp.tablename, grp.cmd, sqlerrm;
    end;
  end loop;
end $$;

-- 2. purge_old_activity_logs: signed-in execute band. Cron aur
--    database ke andar ke call owner ke roop mein chalte rehte hain.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'purge_old_activity_logs'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

-- 3. book_session_as_student purana overload band (naya wala,
--    p_idempotency_key wala, khula rehta hai).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'book_session_as_student'
       and 'p_session_type' = any (p.proargnames)
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

commit;
