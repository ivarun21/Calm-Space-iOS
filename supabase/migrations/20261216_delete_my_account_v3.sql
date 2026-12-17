-- Account deletion v3 — Calm Space.
-- Device report: user delete karne par database se delete nahi hua
-- aur login bhi nahi ho raha. Aadha-deleted account do tarah ka
-- hota hai: (a) auth user gaya, profile row bacha — login fail,
-- registration number/email dobara register bhi block; (b) profile
-- gaya, auth user bacha — email login hota hai par app profile na
-- milne par atak jati hai, registration-number login fail.
-- v2 ek transaction tha, lekin har table-delete ki galti chup-chaap
-- nigal leta tha, isliye asal rukawat kabhi dikhti hi nahi thi, aur
-- dashboard se auth/profile delete karne par dusri taraf orphan
-- reh jata tha.
-- v3: (1) sirf missing table/column skip hota hai, asal galti par
-- poora delete rollback — account jaisa tha waisa, login chalta
-- rahega, aadha delete kabhi nahi; (2) auth user delete ho to
-- profile + rows bhi saaf (dashboard delete samet); (3) profile
-- delete ho to auth user bhi saaf; (4) pehle se bache orphan
-- profile (auth gaya, profile bacha) migration lagte hi saaf.
-- Standalone + idempotent. Own account only for the RPC.

begin;

-- Shared row cleanup. p_reg/p_email profile se aate hain jab profile
-- maujood ho; na ho to sirf id-based rows saaf hote hain.
create or replace function public.cleanup_user_rows(
  p_uid uuid, p_reg numeric, p_email text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  fk record;
  stmt text;
  pass integer;
  v_cond text;
begin
  for stmt in
    select unnest(array[
      'delete from public.push_tokens where user_id = $1',
      'delete from public.mood_entries where user_id = $1',
      'delete from public.journal_entries where user_id = $1',
      'delete from public.post_comment where profile_id = $1',
      'delete from public.community_post where profile_id = $1',
      'delete from public.notifications where sender_id = $1',
      'delete from public.messages where sender_id = $1 or receiver_id = $1',
      'delete from public.conversations where participant_1 = $1 or participant_2 = $1',
      'delete from public.conversations where user1_id = $1 or user2_id = $1',
      'delete from public.conversations where student_id = $1 or expert_id = $1',
      'delete from public.book_request where student_id = $1 or expert_id = $1',
      'delete from public.booking_commands where student_id = $1',
      'delete from public.expert_schedule where expert_id = $1',
      'delete from public.student_schedule where peer_id = $1',
      'delete from public.auto_slot_cleared_dates where owner_id = $1',
      'delete from public.event_registrations where user_id = $1',
      'delete from public.content_reports where reporter_id = $1 or reported_user_id = $1',
      'delete from public.reports where reporter_id = $1 or reported_user_id = $1',
      'delete from public.user_blocks where blocker_id = $1 or blocked_id = $1',
      'delete from public.initiatives where created_by = $1',
      'delete from public.library where uploaded_by = $1',
      'delete from public.resources where uploaded_by = $1'
    ])
  loop
    begin
      execute stmt using p_uid;
    exception
      when undefined_table or undefined_column then null;
      when others then
        raise exception 'DELETE_CLEANUP_FAILED [%]: %', stmt, sqlerrm;
    end;
  end loop;

  if p_reg is not null then
    for stmt in
      select unnest(array[
        'delete from public.student_locations where student_reg = $1',
        'delete from public.community_post where user_id::text = $1::text',
        'delete from public.post_comment where user_id::text = $1::text',
        'delete from public.book_request where expert_registration_number::text = $1::text',
        'delete from public.book_request where student_registration_number = $1',
        'delete from public.login_email_attempts where registration_number = $1'
      ])
    loop
      begin
        execute stmt using p_reg;
      exception
        when undefined_table or undefined_column then null;
        when others then
          raise exception 'DELETE_CLEANUP_FAILED [%]: %', stmt, sqlerrm;
      end;
    end loop;
  end if;

  if p_email is not null then
    for stmt in
      select unnest(array[
        'delete from public.contact_submissions where email = $1',
        'delete from public.newsletter_submissions where email = $1'
      ])
    loop
      begin
        execute stmt using p_email;
      exception
        when undefined_table or undefined_column then null;
        when others then
          raise exception 'DELETE_CLEANUP_FAILED [%]: %', stmt, sqlerrm;
      end;
    end loop;
  end if;

  -- Every remaining FK reference to this user, whatever the table,
  -- single- or multi-column. A real failure aborts the whole
  -- deletion (rollback) instead of leaving a half-deleted account.
  for pass in 1..2 loop
    for fk in
      select n.nspname as schema_name, c.relname as table_name,
             string_agg(format('%I = $1', a.attname), ' or ') as cond
        from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a
          on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
       where con.contype = 'f'
         and n.nspname = 'public'
         and c.relname <> 'profiles'
         and c.relkind in ('r','p')
         and con.confrelid in ('public.profiles'::regclass,
                               'auth.users'::regclass)
       group by n.nspname, c.relname, con.oid
    loop
      begin
        execute format('delete from %I.%I where %s',
                       fk.schema_name, fk.table_name, fk.cond)
          using p_uid;
      exception
        when undefined_table or undefined_column then null;
        when others then
          raise exception 'DELETE_CLEANUP_FAILED [%.%]: %',
            fk.schema_name, fk.table_name, sqlerrm;
      end;
    end loop;
  end loop;

  -- Uploaded files: direct storage deletes are blocked by the
  -- storage protect-delete trigger, so this stays best-effort; the
  -- client removes files through the Storage API before calling.
  begin
    delete from storage.objects where owner = p_uid;
  exception when others then null;
  end;
end;
$$;
revoke all on function public.cleanup_user_rows(uuid, numeric, text)
  from public, anon, authenticated;

create or replace function public.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reg numeric;
  v_email text;
  v_name text;
  v_role text;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select registration_number, email, name, type::text
    into v_reg, v_email, v_name, v_role
    from public.profiles where id = v_uid;
  if v_email is null then
    select email into v_email from auth.users where id = v_uid;
  end if;

  begin
    insert into public.audit_log
      (actor_id, actor_name, actor_role, action, target_type, target_id, details)
    values (v_uid, v_name, v_role, 'account.delete', 'profiles',
            v_uid::text, '{}'::jsonb);
  exception when others then null;
  end;

  perform public.cleanup_user_rows(v_uid, v_reg, v_email);

  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;

  -- Pakka saboot: dono taraf gaya, warna poora rollback.
  if exists (select 1 from public.profiles where id = v_uid)
     or exists (select 1 from auth.users where id = v_uid) then
    raise exception 'DELETE_NOT_COMPLETE';
  end if;

  return true;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Dashboard / admin se auth user delete ho to profile aur rows bhi
-- saaf hon — orphan profile kabhi na bache.
create or replace function public.cleanup_after_auth_user_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reg numeric;
  v_email text;
begin
  select registration_number, email into v_reg, v_email
    from public.profiles where id = old.id;
  perform public.cleanup_user_rows(old.id, v_reg, coalesce(v_email, old.email));
  delete from public.profiles where id = old.id;
  return old;
end;
$$;
revoke all on function public.cleanup_after_auth_user_delete()
  from public, anon, authenticated;
drop trigger if exists cleanup_after_auth_user_delete on auth.users;
create trigger cleanup_after_auth_user_delete
  after delete on auth.users
  for each row execute function public.cleanup_after_auth_user_delete();

-- Table editor / admin se profile delete ho to auth user bhi saaf
-- ho — login-atkha hua aadha account kabhi na bache. Orphan profile
-- (auth pehle se gaya) par ye no-op hai.
create or replace function public.cleanup_after_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.cleanup_user_rows(old.id, old.registration_number, old.email);
  delete from auth.users where id = old.id;
  return old;
end;
$$;
revoke all on function public.cleanup_after_profile_delete()
  from public, anon, authenticated;
drop trigger if exists cleanup_after_profile_delete on public.profiles;
create trigger cleanup_after_profile_delete
  after delete on public.profiles
  for each row execute function public.cleanup_after_profile_delete();

-- Pehle se bache orphan profile saaf karo (auth gaya, profile
-- bacha): inhi ki wajah se login fail aur dobara register block
-- hota hai. Live account kabhi nahi chhuta.
do $$
declare p record;
begin
  for p in
    select pr.id, pr.registration_number as reg, pr.email
      from public.profiles pr
     where not exists (select 1 from auth.users u where u.id = pr.id)
  loop
    perform public.cleanup_user_rows(p.id, p.reg, p.email);
    delete from public.profiles where id = p.id;
  end loop;
end $$;

commit;
