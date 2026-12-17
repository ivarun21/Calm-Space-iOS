-- Delete cleanup v4 — Calm Space.
-- Live jaanch (16 Dec 2026): account delete ruk raha tha kyunki
-- cleanup mood_analytics se delete karta tha jo ek VIEW hai
-- ("cannot delete from view"), aur community user_id bigint hai
-- jabki statement text se tulna karta tha. v4: view wali line
-- hatayi, user_id tulna dono taraf text, FK loop sirf asli table.
-- Standalone + idempotent; live par lagana hai, uske baad delete
-- dobara chalega.
begin;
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

commit;
