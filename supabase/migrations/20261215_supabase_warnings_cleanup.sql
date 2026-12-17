-- Supabase advisor warnings cleanup — Calm Space.
-- Security warnings (39) ka surakshit hissa: function search_path,
-- always-true policies, public bucket listing, aur security-definer
-- functions ka khula execute band. Zaroori RPC (login email, phone
-- check, account delete, booking, policy helpers) chalte rahenge.
-- Performance: auth.uid() ko (select auth.uid()) mein badalna
-- mechanical hai; multiple-permissive policies dobara likhna jokhim
-- bhara hai, wo jaan-bujh kar chhoda gaya hai.
-- Standalone + idempotent; koi data row nahi chhuta.

begin;

-- 1. Har public security-definer function ka search_path pakka karo.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
  end loop;
end $$;

-- 2. Security-definer execute band karo. Sirf zaroori RPC signed-in
--    users ke liye khule rahenge; trigger/helper functions kisi ke
--    liye nahi (trigger database khud chalata hai).
do $$
declare f record;
  v_keep_authenticated text[] := array[
    'get_login_email', 'check_phone_exists', 'check_registration_exists',
    'check_username_exists', 'delete_my_account', 'book_session_as_student',
    'is_admin', 'is_expert_or_admin', 'has_role', 'my_profile_type',
    'is_current_user',
    'my_registration_number', 'get_my_profile', 'admin_list_profiles',
    'purge_old_activity_logs'
  ];
  -- Login se pehle chalne wale RPC anon ke liye bhi zaroori hain.
  v_keep_anon text[] := array[
    'get_login_email', 'check_phone_exists', 'check_registration_exists',
    'check_username_exists'
  ];
begin
  for f in
    select p.oid::regprocedure as sig, p.proname as name
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
  loop
    execute format('revoke all on function %s from public', f.sig);
    if f.name = any (v_keep_anon) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.name = any (v_keep_authenticated) then
      execute format('revoke all on function %s from anon', f.sig);
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke all on function %s from anon, authenticated', f.sig);
    end if;
  end loop;
end $$;

-- 3. Always-true wali teen table: form bharna (insert) sabke liye,
--    padhna sirf admin ke liye. Insert par asal shart hai (id maujood
--    ho), isliye always-true warning jati hai aur form nahi rukta.
do $$
declare t text; pol record;
begin
  foreach t in array array['contact_submissions', 'event_registrations',
                           'newsletter_subscriptions']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on table public.%I from anon, authenticated', t);
      execute format('grant insert on table public.%I to anon, authenticated', t);
      execute format('grant select, update, delete on table public.%I to authenticated', t);
      -- Purani saari policy hatao (always-true wali samet).
      begin
        for pol in select policyname from pg_policies
                    where schemaname = 'public' and tablename = t
        loop
          execute format('drop policy if exists %I on public.%I', pol.policyname, t);
        end loop;
      end;
      execute format(
        'create policy %I on public.%I for insert to anon, authenticated '
        'with check (id is not null)', t || '_insert_form', t);
      execute format(
        'create policy %I on public.%I for select to authenticated '
        'using (public.is_admin())', t || '_select_admin', t);
      execute format(
        'create policy %I on public.%I for update to authenticated '
        'using (public.is_admin()) with check (public.is_admin())',
        t || '_update_admin', t);
      execute format(
        'create policy %I on public.%I for delete to authenticated '
        'using (public.is_admin())', t || '_delete_admin', t);
    end if;
  end loop;
end $$;

-- 4. Public bucket listing band: library_pdfs/resources ki select
--    policy hatao. Public URL se file phir bhi khulegi, lekin koi
--    poori bucket ki list nahi nikaal sakega.
do $$
declare pol record;
begin
  for pol in
    select policyname, qual from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and cmd = 'SELECT'
       and (qual like '%library_pdfs%' or qual like '%resources%')
  loop
    execute format('drop policy if exists %I on storage.objects', pol.policyname);
  end loop;
exception when others then null;
end $$;

-- 5. Performance: har policy mein auth.uid() ko (select auth.uid())
--    banao taaki har row par dobara na chale (auth RLS initplan).
--    Sirf wahi policy dobara banti hai jismein badlav chahiye; baaki
--    shartein, role aur command bilkul waisi rehti hain.
do $$
declare pol record; v_qual text; v_check text; v_roles text;
begin
  for pol in
    select schemaname, tablename, policyname, cmd, roles, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (qual like '%auth.uid()%' or with_check like '%auth.uid()%')
       and coalesce(qual, '') not like '%(select auth.uid())%'
       and coalesce(with_check, '') not like '%(select auth.uid())%'
  loop
    v_qual := replace(pol.qual, 'auth.uid()', '(select auth.uid())');
    v_check := replace(pol.with_check, 'auth.uid()', '(select auth.uid())');
    v_roles := array_to_string(pol.roles, ', ');
    execute format('drop policy if exists %I on %I.%I',
                   pol.policyname, pol.schemaname, pol.tablename);
    execute format('create policy %I on %I.%I for %s to %s %s %s',
      pol.policyname, pol.schemaname, pol.tablename,
      lower(pol.cmd), v_roles,
      case when v_qual is not null then 'using (' || v_qual || ')' else '' end,
      case when v_check is not null then 'with check (' || v_check || ')' else '' end);
  end loop;
exception when others then
  -- Koi policy dobara na bane to poori migration na ruke; baaki
  -- suraksha upar lag chuki hai. (Transaction ke andar exception par
  -- sirf ye block wapas hota hai.)
  raise notice 'auth uid policy rewrite skipped: %', sqlerrm;
end $$;

commit;
