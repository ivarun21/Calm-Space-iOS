-- Account deletion v2 — Calm Space.
-- Varun: account delete still does not work and his data must go.
-- v1 deleted a fixed list of tables; any other table holding a
-- foreign key to profiles/auth.users (conversations, journal,
-- reports, registrations, ...) made the final profile/auth delete
-- fail, and the whole transaction rolled back — nothing deleted.
-- v2 removes the user's rows from EVERY public table that references
-- profiles(id) or auth.users(id) (found from the FK catalogue, so
-- legacy/web tables are covered too), plus known non-FK ownership
-- columns, storage objects, then profile, then the auth user.
-- Own account only (auth.uid()). Idempotent; safe to re-run.

begin;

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
  fk record;
  stmt text;
  pass integer;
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

  -- Record the deletion in the activity log first (guarded: the log
  -- table may not be migrated yet). audit_log has no FK to the user,
  -- so the record survives the account it describes.
  begin
    insert into public.audit_log
      (actor_id, actor_name, actor_role, action, target_type, target_id, details)
    values (v_uid, v_name, v_role, 'account.delete', 'profiles',
            v_uid::text, '{}'::jsonb);
  exception when others then null;
  end;

  -- Known ownership columns that may not be foreign keys. Each is
  -- best-effort: a missing legacy table/column never blocks deletion.
  for stmt in
    select unnest(array[
      'delete from public.push_tokens where user_id = $1',
      'delete from public.mood_entries where user_id = $1',
      'delete from public.mood_analytics where user_id = $1',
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
      execute stmt using v_uid;
    exception when others then null;
    end;
  end loop;

  if v_reg is not null then
    for stmt in
      select unnest(array[
        'delete from public.student_locations where student_reg = $1',
        'delete from public.community_post where user_id = $1::text',
        'delete from public.post_comment where user_id = $1::text',
        'delete from public.book_request where expert_registration_number = $1::text',
        'delete from public.book_request where student_registration_number = $1'
      ])
    loop
      begin
        execute stmt using v_reg;
      exception when others then null;
      end;
    end loop;
  end if;

  if v_email is not null then
    for stmt in
      select unnest(array[
        'delete from public.contact_submissions where email = $1',
        'delete from public.newsletter_submissions where email = $1'
      ])
    loop
      begin
        execute stmt using v_email;
      exception when others then null;
      end;
    end loop;
  end if;

  -- Every remaining FK reference to this user, whatever the table.
  -- Two passes so chained references clear in dependency order.
  for pass in 1..2 loop
    for fk in
      select n.nspname as schema_name, c.relname as table_name,
             a.attname as column_name
        from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a
          on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
       where con.contype = 'f'
         and array_length(con.conkey, 1) = 1
         and n.nspname = 'public'
         and c.relname <> 'profiles'
         and con.confrelid in ('public.profiles'::regclass,
                               'auth.users'::regclass)
    loop
      begin
        execute format('delete from %I.%I where %I = $1',
                       fk.schema_name, fk.table_name, fk.column_name)
          using v_uid;
      exception when others then null;
      end;
    end loop;
  end loop;

  -- Uploaded files owned by the account (guarded).
  begin
    delete from storage.objects where owner = v_uid;
  exception when others then null;
  end;

  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;

  return true;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
