-- Admin block = login band + admin updates pakke (16 Dec 2026, Varun).
-- NOT applied live yet: Varun ki haan ke baad chalana hai.
-- Standalone + idempotent; koi data row delete nahi hota (sirf
-- blocked user ke login session khatm hote hain, wahi iska kaam hai).
--
-- Asar, number se:
-- 1. profiles mein is_admin_blocked jodta hai. Admin ne pehle se
--    jinhe block kiya tha (user_blocks mein admin wali row), wo
--    backfill se admin-blocked ban jaate hain aur unke chalu login
--    session khatm ho jaate hain.
-- 2. Admin block karte hi user logout ho jayega aur dobara login
--    nahi kar payega (session khatm + naya session banne par rok +
--    app login par jaanch). Admin unblock kare to login phir chalega.
--    Peer/expert ka personal block sirf unke liye hai — usse kisi
--    ka login band nahi hota.
-- 3. Blocked user ke purane message kahin delete/hide nahi hote;
--    ye migration message ko haath hi nahi lagati. Blocked user
--    naya message bhi nahi bhej payega (restrictive policy).
-- 4. Admin ke update pakke raaste se honge: role change, block,
--    announcement edit — security-definer RPC, server khud admin
--    jaanchta hai, purani RLS chup-chaap 0 row nahi degi.
-- 5. Admin ko sirf un user ids ki list milegi jinhone authenticator
--    setup kiya hai (Remove Authenticator button sirf unhi par).
--    Kisi ka secret kabhi bahar nahi aata.
-- 6. Role ke purane niyam waisi hi: naya signup STUDENT, khud ka
--    role koi nahi badal sakta, sirf ek admin. Role badalne par
--    audit log fail ho jaye to bhi role change nahi rukega
--    (pehle audit insert fail hone se poora update gir sakta tha).

begin;

-- ---------------------------------------------------------------------
-- 1. Helper: is_admin() (ho to waisa hi, na ho to banao) + grants.
--    Policy jaanch ke liye signed-in user ko ise chalana padta hai.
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

create or replace function public.is_announcement_manager()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text in ('EXPERT', 'ADMIN')
  );
$$;
revoke all on function public.is_announcement_manager() from public, anon;
grant execute on function public.is_announcement_manager() to authenticated;

-- ---------------------------------------------------------------------
-- 2. Admin-block ka nishaan profile par.
-- ---------------------------------------------------------------------
alter table public.profiles
  add column if not exists is_admin_blocked boolean not null default false;
alter table public.profiles
  add column if not exists admin_blocked_at timestamptz;
alter table public.profiles
  add column if not exists admin_blocked_by uuid;

-- Session khatm karna ek jagah: refresh token + session dono.
create or replace function public.kill_user_sessions(p_target uuid)
returns void
language plpgsql security definer set search_path = public, auth, pg_temp
as $$
begin
  begin
    delete from auth.refresh_tokens where user_id::text = p_target::text;
  exception when others then null;
  end;
  begin
    delete from auth.sessions where user_id = p_target;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.kill_user_sessions(uuid)
  from public, anon, authenticated;

-- Purani admin block rows ka backfill (user_blocks table ho tab).
do $$
begin
  if to_regclass('public.user_blocks') is not null then
    update public.profiles p
       set is_admin_blocked = true,
           admin_blocked_at = coalesce(p.admin_blocked_at, now()),
           admin_blocked_by = b.blocker_id
      from public.user_blocks b
      join public.profiles a on a.id = b.blocker_id
     where b.blocked_id = p.id
       and a.type::text = 'ADMIN'
       and p.type::text <> 'ADMIN';
  end if;
exception when others then
  raise notice 'admin block backfill skipped: %', sqlerrm;
end $$;

-- Backfill hue blocked users ke chalu session bhi khatm.
do $$
declare r record;
begin
  for r in select id from public.profiles where is_admin_blocked loop
    perform public.kill_user_sessions(r.id);
  end loop;
exception when others then
  raise notice 'admin block session cleanup skipped: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 3. Guard: is_admin_blocked sirf admin (ya SQL editor/service role)
--    badal sakta hai — blocked user khud ko unblock nahi kar sakta.
--    Saath mein purane niyam: non-admin apna type/registration/
--    email/id nahi badal sakta.
-- ---------------------------------------------------------------------
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.type is distinct from old.type
       or new.registration_number is distinct from old.registration_number
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.is_admin_blocked is distinct from old.is_admin_blocked
       or new.admin_blocked_at is distinct from old.admin_blocked_at
       or new.admin_blocked_by is distinct from old.admin_blocked_by then
      raise exception 'PROFILE_FIELD_NOT_EDITABLE';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_profile_privilege_escalation()
  from public, anon, authenticated;
drop trigger if exists profiles_privilege_guard on public.profiles;
create trigger profiles_privilege_guard
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- Role guard, audit-safe: audit log likhna fail ho to bhi admin ka
-- role change nahi rukega.
create or replace function public.guard_profile_type_change()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.type is distinct from old.type and auth.uid() is not null then
    if not public.is_admin() then
      raise exception 'Only an admin can change a user role';
    end if;
    if auth.uid() = old.id then
      raise exception 'You cannot change your own role';
    end if;
    begin
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'role.change', 'profiles', old.id::text,
              jsonb_build_object('from', old.type::text, 'to', new.type::text));
    exception when others then null;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type_change()
  from public, anon, authenticated;
drop trigger if exists guard_profile_type_change on public.profiles;
create trigger guard_profile_type_change
  before update of type on public.profiles
  for each row execute function public.guard_profile_type_change();

-- ---------------------------------------------------------------------
-- 4. user_blocks se sync: admin block kare (purani app se bhi) to
--    is_admin_blocked lage aur session khatm; admin unblock kare
--    to nishaan hate. Peer/expert block se kuch nahi hota.
-- ---------------------------------------------------------------------
create or replace function public.sync_admin_block_from_user_blocks()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_blocker_type text;
begin
  if tg_op = 'INSERT' then
    select type::text into v_blocker_type
      from public.profiles where id = new.blocker_id;
    if v_blocker_type = 'ADMIN' then
      update public.profiles
         set is_admin_blocked = true,
             admin_blocked_at = now(),
             admin_blocked_by = new.blocker_id
       where id = new.blocked_id and type::text <> 'ADMIN';
      perform public.kill_user_sessions(new.blocked_id);
    end if;
    return new;
  end if;
  -- DELETE
  select type::text into v_blocker_type
    from public.profiles where id = old.blocker_id;
  if v_blocker_type = 'ADMIN' and not exists (
       select 1 from public.user_blocks b
       join public.profiles a on a.id = b.blocker_id
        where b.blocked_id = old.blocked_id
          and a.type::text = 'ADMIN') then
    update public.profiles
       set is_admin_blocked = false,
           admin_blocked_at = null,
           admin_blocked_by = null
     where id = old.blocked_id;
  end if;
  return old;
exception when others then
  -- Sync fail ho to bhi asal block/unblock na ruke; RPC wala raasta
  -- aur app ki login jaanch phir bhi kaam karte hain.
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_admin_block_from_user_blocks()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.user_blocks') is not null then
    execute 'drop trigger if exists sync_admin_block on public.user_blocks';
    execute 'create trigger sync_admin_block '
         || 'after insert or delete on public.user_blocks '
         || 'for each row execute function public.sync_admin_block_from_user_blocks()';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. RPC: admin block/unblock (pakka raasta).
-- ---------------------------------------------------------------------
create or replace function public.admin_set_user_block(
  target_user_id uuid,
  blocked boolean
)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  target_type text;
begin
  if caller_id is null or target_user_id is null or blocked is null then
    raise exception 'Not allowed';
  end if;
  if target_user_id = caller_id then
    raise exception 'Admin cannot block themselves';
  end if;
  if not public.is_admin() then
    raise exception 'Only admin can block a user this way';
  end if;
  select type::text into target_type
    from public.profiles where id = target_user_id;
  if target_type is null then
    raise exception 'User not found';
  end if;
  if target_type = 'ADMIN' then
    raise exception 'The admin account cannot be blocked';
  end if;

  if blocked then
    update public.profiles
       set is_admin_blocked = true,
           admin_blocked_at = now(),
           admin_blocked_by = caller_id
     where id = target_user_id;
    -- UI ki blocked list user_blocks se aati hai, row wahan bhi rakho.
    begin
      insert into public.user_blocks (blocker_id, blocked_id)
      values (caller_id, target_user_id)
      on conflict (blocker_id, blocked_id) do nothing;
    exception when others then null;
    end;
    perform public.kill_user_sessions(target_user_id);
  else
    begin
      delete from public.user_blocks
       where blocker_id = caller_id and blocked_id = target_user_id;
    exception when others then null;
    end;
    -- Koi aur purani admin block row bachi ho to nishaan rehne do.
    if not exists (
         select 1 from public.user_blocks b
         join public.profiles a on a.id = b.blocker_id
          where b.blocked_id = target_user_id
            and a.type::text = 'ADMIN') then
      update public.profiles
         set is_admin_blocked = false,
             admin_blocked_at = null,
             admin_blocked_by = null
       where id = target_user_id;
    end if;
  end if;
  return blocked;
end;
$$;
revoke all on function public.admin_set_user_block(uuid, boolean)
  from public, anon;
grant execute on function public.admin_set_user_block(uuid, boolean)
  to authenticated;

-- Signed-in user khud jaanche: kya main admin-blocked hoon?
create or replace function public.am_i_admin_blocked()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(
    (select is_admin_blocked from public.profiles where id = auth.uid()),
    false);
$$;
revoke all on function public.am_i_admin_blocked() from public, anon;
grant execute on function public.am_i_admin_blocked() to authenticated;

-- Naya login session bante hi rok (database taraf pakka). Auth schema
-- par trigger har setup mein nahi lag pata, isliye fail ho to baaki
-- migration nahi rukti — session-kill + app jaanch phir bhi rehte hain.
create or replace function public.guard_admin_blocked_session()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.profiles
              where id = new.user_id and is_admin_blocked) then
    raise exception 'Account blocked by admin';
  end if;
  return new;
exception
  when raise_exception then raise;
  when others then return new;
end;
$$;
revoke all on function public.guard_admin_blocked_session()
  from public, anon, authenticated;
do $$
begin
  execute 'drop trigger if exists guard_admin_blocked_session on auth.sessions';
  execute 'create trigger guard_admin_blocked_session '
       || 'before insert on auth.sessions '
       || 'for each row execute function public.guard_admin_blocked_session()';
exception when others then
  raise notice 'auth session guard skipped: %', sqlerrm;
end $$;

-- Blocked user naya message na bhej paye, chahe purana session
-- kahin bacha ho. Purane message padhne par koi rok nahi hai.
do $$
begin
  if to_regclass('public.messages') is not null then
    execute 'drop policy if exists "messages_insert_not_admin_blocked" on public.messages';
    execute 'create policy "messages_insert_not_admin_blocked" on public.messages '
         || 'as restrictive for insert to authenticated '
         || 'with check (not exists (select 1 from public.profiles '
         || 'where id = auth.uid() and is_admin_blocked))';
  end if;
exception when others then
  raise notice 'messages blocked-insert policy skipped: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 6. RPC: admin role change (pakka raasta). STUDENT/PEER/EXPERT hi;
--    ADMIN yahan se kabhi nahi banta, khud ka role nahi badalta.
-- ---------------------------------------------------------------------
create or replace function public.admin_set_user_role(
  target_user_id uuid,
  new_type text
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  target_type text;
  saved_type text;
begin
  if caller_id is null or target_user_id is null then
    raise exception 'Not allowed';
  end if;
  if new_type not in ('STUDENT', 'PEER', 'EXPERT') then
    raise exception 'Role not allowed';
  end if;
  if target_user_id = caller_id then
    raise exception 'Admin cannot change their own role';
  end if;
  if not public.is_admin() then
    raise exception 'Only admin can change user roles';
  end if;
  select type::text into target_type
    from public.profiles where id = target_user_id;
  if target_type is null then
    raise exception 'User not found';
  end if;
  if target_type = 'ADMIN' then
    raise exception 'The admin account role cannot be changed';
  end if;

  -- Literal se update: type enum ho ya text, dono mein chalega.
  execute format(
    'update public.profiles set type = %L where id = %L returning type::text',
    new_type, target_user_id)
    into saved_type;
  return jsonb_build_object('id', target_user_id, 'type', saved_type);
end;
$$;
revoke all on function public.admin_set_user_role(uuid, text)
  from public, anon;
grant execute on function public.admin_set_user_role(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7. RPC: announcement edit (expert/admin). Literal update taaki
--    receiver_type/priority enum hon to bhi chale.
-- ---------------------------------------------------------------------
create or replace function public.update_announcement(
  announcement_id uuid,
  new_title text,
  new_message text,
  new_receiver_type text,
  new_priority text
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  saved jsonb;
begin
  if auth.uid() is null or announcement_id is null then
    raise exception 'Not allowed';
  end if;
  if not public.is_announcement_manager() then
    raise exception 'Only expert or admin can edit announcements';
  end if;
  if coalesce(btrim(new_title), '') = ''
     or coalesce(btrim(new_message), '') = '' then
    raise exception 'Announcement text is required';
  end if;
  execute format(
    'update public.notifications '
    || 'set title = %L, message = %L, receiver_type = %L, priority = %L '
    || 'where id = %L returning to_jsonb(notifications.*)',
    new_title, new_message, new_receiver_type, new_priority, announcement_id)
    into saved;
  if saved is null then
    raise exception 'Announcement not found';
  end if;
  return saved;
end;
$$;
revoke all on function public.update_announcement(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.update_announcement(uuid, text, text, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. RPC: admin ko sirf un ids ki list jinhone authenticator setup
--    kiya hai. Secret/factor ki koi detail bahar nahi aati.
-- ---------------------------------------------------------------------
create or replace function public.admin_list_authenticator_users()
returns table (user_id uuid)
language plpgsql stable security definer
set search_path = public, auth, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only admin can list authenticator users';
  end if;
  return query
    select distinct f.user_id
      from auth.mfa_factors f
     where f.status = 'verified';
end;
$$;
revoke all on function public.admin_list_authenticator_users()
  from public, anon;
grant execute on function public.admin_list_authenticator_users()
  to authenticated;

-- ---------------------------------------------------------------------
-- 9. Admin update policies (permissive, purani policies ke saath
--    OR hoti hain): admin profile update, expert/admin announcement
--    update, admin report status — RLS inhe chup-chaap na roke.
-- ---------------------------------------------------------------------
grant select, update on table public.profiles to authenticated;
drop policy if exists "profiles_update_admin_v2" on public.profiles;
create policy "profiles_update_admin_v2" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

do $$
begin
  if to_regclass('public.notifications') is not null then
    execute 'grant select, update on table public.notifications to authenticated';
    execute 'drop policy if exists "notifications_update_manager_v2" on public.notifications';
    execute 'create policy "notifications_update_manager_v2" on public.notifications '
         || 'for update to authenticated '
         || 'using (public.is_announcement_manager()) '
         || 'with check (public.is_announcement_manager())';
  end if;
  if to_regclass('public.content_reports') is not null then
    execute 'grant select, update on table public.content_reports to authenticated';
    execute 'drop policy if exists "content_reports_update_admin_v2" on public.content_reports';
    execute 'create policy "content_reports_update_admin_v2" on public.content_reports '
         || 'for update to authenticated '
         || 'using (public.is_admin()) with check (public.is_admin())';
  end if;
  -- Community post/comment, SOS location, booking, help: admin ke
  -- edit/delete/cancel bhi RLS par chup-chaap na rukein.
  if to_regclass('public.community_post') is not null then
    execute 'grant select, update, delete on table public.community_post to authenticated';
    execute 'drop policy if exists "community_post_admin_manage_v2" on public.community_post';
    execute 'create policy "community_post_admin_manage_v2" on public.community_post '
         || 'for all to authenticated '
         || 'using (public.is_admin()) with check (public.is_admin())';
  end if;
  if to_regclass('public.post_comment') is not null then
    execute 'grant select, update, delete on table public.post_comment to authenticated';
    execute 'drop policy if exists "post_comment_admin_manage_v2" on public.post_comment';
    execute 'create policy "post_comment_admin_manage_v2" on public.post_comment '
         || 'for all to authenticated '
         || 'using (public.is_admin()) with check (public.is_admin())';
  end if;
  if to_regclass('public.student_locations') is not null then
    execute 'grant select, update on table public.student_locations to authenticated';
    execute 'drop policy if exists "student_locations_admin_update_v2" on public.student_locations';
    execute 'create policy "student_locations_admin_update_v2" on public.student_locations '
         || 'for update to authenticated '
         || 'using (public.is_admin()) with check (public.is_admin())';
  end if;
  if to_regclass('public.book_request') is not null then
    execute 'grant select, update on table public.book_request to authenticated';
    execute 'drop policy if exists "book_request_admin_update_v2" on public.book_request';
    execute 'create policy "book_request_admin_update_v2" on public.book_request '
         || 'for update to authenticated '
         || 'using (public.is_admin()) with check (public.is_admin())';
  end if;
  if to_regclass('public.help') is not null then
    execute 'grant select, delete on table public.help to authenticated';
    execute 'drop policy if exists "help_admin_delete_v2" on public.help';
    execute 'create policy "help_admin_delete_v2" on public.help '
         || 'for delete to authenticated using (public.is_admin())';
  end if;
exception when others then
  raise notice 'admin update policies skipped: %', sqlerrm;
end $$;

commit;
