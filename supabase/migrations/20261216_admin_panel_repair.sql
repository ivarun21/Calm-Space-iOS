-- Admin panel repair — Calm Space (16 Dec 2026 live test, admin test account).
-- Live saboot:
-- 1. Koi bhi signup metadata mein type=ADMIN bhej kar ADMIN ban sakta tha.
-- 2. profiles UPDATE, mood_entries SELECT, book_request SELECT sab
--    "column student_id does not exist" par rukte the — purani policies
--    student_id naam ke column ko ishara karti hain jo in tables mein
--    hai hi nahi (owner column ab id/user_id/profile_id hai). Isi se
--    admin role-change, bio/phone save, mood save/list, booking list
--    sab band the.
-- 3. Announcement edit "record new has no field updated_at/read_at" —
--    trigger column maangta hai, column hai nahi.
-- 4. student_locations mein id column hi nahi (PK student_id hai), isliye
--    admin location screen har row chhod deti thi aur deactivate bhi
--    id se nahi hota tha.
-- 5. admin_list_profiles() live mein hai hi nahi; content_reports aur
--    user_blocks tables bhi nahi hain (reports/block aadha fallback par).
-- Standalone + idempotent; koi data row delete nahi hota.

begin;

-- ---------------------------------------------------------------------
-- 1. is_admin() helper (ho to waisa hi, na ho to banao).
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text = 'ADMIN'
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 2. Self-signup se ADMIN/EXPERT/PEER nahi banega.
-- Naya profile hamesha STUDENT banta hai; role sirf maujooda admin
-- badal sakta hai, aur admin apna role khud nahi badal sakta.
-- SQL editor / service role (auth.uid() null) par rok nahi hai, taaki
-- dashboard se jaan-bujh kar role theek ho sake.
-- ---------------------------------------------------------------------
create or replace function public.guard_profile_type()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.type::text <> 'STUDENT' and auth.uid() is not null
       and not public.is_admin() then
      new.type := 'STUDENT';
    end if;
    return new;
  end if;
  if new.type::text is distinct from old.type::text
     and auth.uid() is not null then
    if auth.uid() = old.id then
      raise exception 'You cannot change your own role';
    end if;
    if not public.is_admin() then
      raise exception 'Only an admin can change user roles';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type() from public, anon, authenticated;

drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type
  before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

-- ---------------------------------------------------------------------
-- 3. Admin user list + public profile view + own profile.
-- (20261214_public_profiles.sql ka zaroori hissa; get_login_email ko
-- haath nahi lagaya — login repair wala version hi sahi hai.)
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists bio text;

create or replace view public.public_profiles as
  select id, name, username, type, registration_number, course,
         profile_picture_index, bio
  from public.profiles;
revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

create or replace function public.get_my_profile()
returns setof public.profiles
language sql stable security definer set search_path = public, pg_temp
as $$
  select * from public.profiles where id = auth.uid();
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

create or replace function public.admin_list_profiles()
returns setof public.profiles
language sql stable security definer set search_path = public, pg_temp
as $$
  select * from public.profiles where public.is_admin();
$$;
revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;

-- ---------------------------------------------------------------------
-- 4. Announcement edit: trigger jin column ko maangta hai wo jodo.
-- ---------------------------------------------------------------------
alter table public.notifications
  add column if not exists updated_at timestamptz not null default now();
alter table public.notifications
  add column if not exists read_at timestamptz;

-- ---------------------------------------------------------------------
-- 5. SOS location: app ko id chahiye (list + deactivate dono id se).
-- ---------------------------------------------------------------------
alter table public.student_locations
  add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists student_locations_id_idx
  on public.student_locations (id);

-- Admin help message delete kar sake (settings screen ka button).
grant select, insert, delete on table public.help to authenticated;
drop policy if exists "help_delete_admin" on public.help;
create policy "help_delete_admin" on public.help
  for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- 6. book_request.student_id: purani policy/trigger is column ko
-- maangte hain. Column jodo, purani booking registration number se
-- bharo, aur nayi booking par trigger student_id bhi bhare.
-- ---------------------------------------------------------------------
alter table public.book_request
  add column if not exists student_id uuid;

update public.book_request b
   set student_id = p.id
  from public.profiles p
 where b.student_id is null
   and b.student_registration_number is not null
   and p.registration_number = b.student_registration_number;

create or replace function public.fill_book_request_student()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  select coalesce(new.student_id, p.id),
         coalesce(new.student_email, p.email),
         coalesce(new.student_course::text, p.course::text),
         coalesce(new.user_name, new.student_name, p.name),
         coalesce(new.student_name, p.name)
    into new.student_id, new.student_email, new.student_course,
         new.user_name, new.student_name
    from public.profiles p
   where p.id = new.student_id
      or (new.student_id is null
          and new.student_registration_number is not null
          and p.registration_number = new.student_registration_number)
   limit 1;
  return new;
exception when others then return new;
end $$;
revoke all on function public.fill_book_request_student() from public, anon, authenticated;
drop trigger if exists fill_book_request_student on public.book_request;
create trigger fill_book_request_student
  before insert on public.book_request
  for each row execute function public.fill_book_request_student();

-- ---------------------------------------------------------------------
-- 7. Tooti policies ki marammat: jo policy student_id ko ishara karti
-- hai lekin us table mein student_id column hai hi nahi, wahan owner
-- column ka asal naam laga kar policy dobara banao. Baaki shartein
-- (cmd, roles, permissive/restrictive) waisi hi rehti hain.
-- ---------------------------------------------------------------------
do $$
declare
  pol record;
  v_owner text;
  v_qual text;
  v_check text;
  v_sql text;
  v_map jsonb := jsonb_build_object(
    'profiles', 'id',
    'mood_entries', 'user_id',
    'journal_entries', 'user_id',
    'gratitude_entries', 'user_id',
    'community_post', 'profile_id',
    'post_comment', 'profile_id',
    'help', 'sender_id',
    'messages', 'sender_id',
    'notifications', 'sender_id',
    'expert_schedule', 'expert_id',
    'student_schedule', 'peer_id',
    'push_tokens', 'user_id',
    'audit_log', 'actor_id'
  );
begin
  for pol in
    select * from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ '\ystudent_id\y'
            or coalesce(with_check, '') ~ '\ystudent_id\y')
  loop
    -- Table mein student_id hai to policy sahi hai, chhodo.
    if exists (select 1 from information_schema.columns
                where table_schema = 'public'
                  and table_name = pol.tablename
                  and column_name = 'student_id') then
      continue;
    end if;
    v_owner := v_map ->> pol.tablename;
    if v_owner is null then
      raise notice 'admin repair: % policy % student_id maangti hai, owner column pata nahi — chhod diya',
        pol.tablename, pol.policyname;
      continue;
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public'
                      and table_name = pol.tablename
                      and column_name = v_owner) then
      raise notice 'admin repair: %.% column nahi hai — policy % chhod di',
        pol.tablename, v_owner, pol.policyname;
      continue;
    end if;
    v_qual := regexp_replace(coalesce(pol.qual, ''), '\ystudent_id\y', v_owner, 'g');
    v_check := regexp_replace(coalesce(pol.with_check, ''), '\ystudent_id\y', v_owner, 'g');
    execute format('drop policy %I on public.%I', pol.policyname, pol.tablename);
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
    raise notice 'admin repair: %.% policy student_id -> %', pol.tablename, pol.policyname, v_owner;
  end loop;
end $$;

-- Toote trigger: jo trigger function new.student_id/old.student_id
-- padhta hai lekin table mein wo column hai hi nahi, wo har write
-- rokta hai — use hatao. Jaane-pehchane sahi trigger nahi chhute.
do $$
declare
  trg record;
begin
  for trg in
    select t.tgname, c.relname as tablename, p.prosrc
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid
     where n.nspname = 'public'
       and not t.tgisinternal
       and p.prosrc ~ '\y(new|old)\.student_id\y'
       and t.tgname not in (
         'sync_provider_slots_on_role', 'log_role_activity',
         'guard_profile_type', 'guard_profile_type_change',
         'profiles_privilege_guard', 'cleanup_after_profile_delete',
         'fill_book_request_student', 'fill_community_user_id')
  loop
    if exists (select 1 from information_schema.columns
                where table_schema = 'public'
                  and table_name = trg.tablename
                  and column_name = 'student_id') then
      continue;
    end if;
    execute format('drop trigger %I on public.%I', trg.tgname, trg.tablename);
    raise notice 'admin repair: toota trigger %.% hataya', trg.tablename, trg.tgname;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 8. Report/block tables (20261214_user_safety.sql ka hissa) — admin
-- reports screen aur asal block isi par chalte hain.
-- ---------------------------------------------------------------------
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on table public.user_blocks from anon, authenticated;
grant select, insert, delete on table public.user_blocks to authenticated;
drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own" on public.user_blocks
  for select to authenticated using (blocker_id = auth.uid());
drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own" on public.user_blocks
  for insert to authenticated with check (blocker_id = auth.uid());
drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own" on public.user_blocks
  for delete to authenticated using (blocker_id = auth.uid());

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'message', 'user')),
  target_id text not null check (char_length(target_id) between 1 and 100),
  reason text not null check (char_length(reason) between 1 and 100),
  status text not null default 'pending'
    check (status in ('pending', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);
create index if not exists content_reports_status_created_idx
  on public.content_reports (status, created_at desc);
alter table public.content_reports enable row level security;
revoke all on table public.content_reports from anon, authenticated;
grant select, insert, update on table public.content_reports to authenticated;
drop policy if exists "content_reports_insert_own" on public.content_reports;
create policy "content_reports_insert_own" on public.content_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and reported_user_id is distinct from auth.uid());
drop policy if exists "content_reports_select_own_or_admin" on public.content_reports;
create policy "content_reports_select_own_or_admin" on public.content_reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
drop policy if exists "content_reports_update_admin" on public.content_reports;
create policy "content_reports_update_admin" on public.content_reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
