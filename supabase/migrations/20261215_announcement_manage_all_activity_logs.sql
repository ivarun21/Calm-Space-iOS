-- Announcement manage-all + activity logs — Calm Space.
-- Varun: every EXPERT and ADMIN may edit/delete ANY announcement
-- (not only their own), and every such activity must be recorded in
-- admin-visible logs saved in the database, auto-deleted after one
-- month so illegal/misuse activity can be traced.
-- Standalone + idempotent; safe before/after the other announcement
-- and RBAC migrations. No existing row is touched (except audit rows
-- older than 30 days, which is the requested retention rule).
-- Live receiver_type is an enum without 'ADMIN'; cast to text.

begin;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and type::text = 'ADMIN');
$$;

create or replace function public.is_expert_or_admin()
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and type::text in ('EXPERT', 'ADMIN'));
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_expert_or_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_expert_or_admin() to authenticated;

-- ------------------------------------------------------------------
-- Activity log table (same audit_log the client already writes to)
-- ------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null check (char_length(action) between 1 and 80),
  target_type text not null check (char_length(target_type) between 1 and 80),
  target_id text check (target_id is null or char_length(target_id) <= 128),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.audit_log add column if not exists actor_name text;
alter table public.audit_log add column if not exists actor_role text;
create index if not exists audit_log_created_idx
  on public.audit_log (created_at desc);
create index if not exists audit_log_actor_created_idx
  on public.audit_log (actor_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon;
grant select, insert on table public.audit_log to authenticated;

drop policy if exists "audit_log_insert_own" on public.audit_log;
create policy "audit_log_insert_own" on public.audit_log
  for insert to authenticated with check (actor_id = auth.uid());

drop policy if exists "audit_log_select_admin" on public.audit_log;
create policy "audit_log_select_admin" on public.audit_log
  for select to authenticated using (public.is_admin());
-- No UPDATE/DELETE policy: logs cannot be rewritten via the API.
-- Retention purge runs through the security-definer function below.

-- One-month retention. Called on every logged activity and when an
-- admin opens the logs page; pg_cron is scheduled too when available.
create or replace function public.purge_old_activity_logs()
returns integer language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_deleted integer;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only an admin can purge activity logs';
  end if;
  delete from public.audit_log
   where created_at < now() - interval '30 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.purge_old_activity_logs() from public, anon;
grant execute on function public.purge_old_activity_logs() to authenticated;

-- Server-side logger used by triggers: actor name/role are stamped
-- from profiles, never trusted from the client.
create or replace function public.log_activity(
  p_action text, p_target_type text, p_target_id text,
  p_details jsonb default '{}'::jsonb
) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare v_name text; v_role text;
begin
  if auth.uid() is null then return; end if;
  select name, type::text into v_name, v_role
    from public.profiles where id = auth.uid();
  insert into public.audit_log
    (actor_id, actor_name, actor_role, action, target_type, target_id, details)
  values (auth.uid(), v_name, v_role, p_action, p_target_type, p_target_id,
          coalesce(p_details, '{}'::jsonb));
  delete from public.audit_log
   where created_at < now() - interval '30 days';
exception when others then
  null; -- logging must never block the activity itself
end;
$$;
revoke all on function public.log_activity(text, text, text, jsonb)
  from public, anon, authenticated;

-- ------------------------------------------------------------------
-- Announcements: expert/admin manage ALL
-- ------------------------------------------------------------------
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon;
grant select, insert, update, delete on table public.notifications to authenticated;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'notifications'
  loop
    execute format('drop policy if exists %I on public.notifications', pol.policyname);
  end loop;
end $$;

-- Experts/admins read every announcement (to manage them); everyone
-- else reads only their audience. Peers are students too.
create policy "notifications_select_audience" on public.notifications
  for select to authenticated
  using (
    public.is_expert_or_admin()
    or sender_id = auth.uid()
    or receiver_type::text = 'ALL'
    or exists (
      select 1 from public.profiles
      where id = auth.uid()
        and ((type::text = 'STUDENT' and receiver_type::text = 'STUDENTS')
          or (type::text = 'PEER' and receiver_type::text in ('STUDENTS', 'PEERS')))
    )
  );

create policy "notifications_insert_author" on public.notifications
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and receiver_type::text in ('ALL', 'STUDENTS', 'PEERS', 'EXPERTS')
    and char_length(title) between 1 and 120
    and char_length(message) between 1 and 2000
    and exists (
      select 1 from public.profiles
      where id = auth.uid()
        and type::text = sender_type::text
        and type::text in ('EXPERT', 'ADMIN')
    )
  );

-- Any expert/admin may edit any announcement.
create policy "notifications_update_manage_all" on public.notifications
  for update to authenticated
  using (public.is_expert_or_admin())
  with check (
    public.is_expert_or_admin()
    and receiver_type::text in ('ALL', 'STUDENTS', 'PEERS', 'EXPERTS')
    and char_length(title) between 1 and 120
    and char_length(message) between 1 and 2000
  );

-- Any expert/admin may delete any announcement.
create policy "notifications_delete_manage_all" on public.notifications
  for delete to authenticated
  using (public.is_expert_or_admin());

-- Authorship can never be transferred by an edit.
create or replace function public.guard_announcement_author()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.sender_id is distinct from old.sender_id
     or new.sender_type::text is distinct from old.sender_type::text then
    raise exception 'Announcement author cannot be changed';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_announcement_author on public.notifications;
create trigger guard_announcement_author
  before update on public.notifications
  for each row execute function public.guard_announcement_author();

-- ------------------------------------------------------------------
-- Activity triggers (authoritative, cannot be skipped by a client)
-- ------------------------------------------------------------------
create or replace function public.log_announcement_activity()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    perform public.log_activity('announcement.create', 'notifications',
      new.id::text, jsonb_build_object('title', new.title,
        'audience', new.receiver_type::text));
    return new;
  elsif tg_op = 'UPDATE' then
    if new.title is distinct from old.title
       or new.message is distinct from old.message
       or new.receiver_type::text is distinct from old.receiver_type::text
       or new.priority::text is distinct from old.priority::text then
      perform public.log_activity('announcement.edit', 'notifications',
        new.id::text, jsonb_build_object('title', new.title,
          'author_id', new.sender_id::text,
          'edited_own', new.sender_id = auth.uid()));
    end if;
    return new;
  else
    perform public.log_activity('announcement.delete', 'notifications',
      old.id::text, jsonb_build_object('title', old.title,
        'author_id', old.sender_id::text,
        'deleted_own', old.sender_id = auth.uid()));
    return old;
  end if;
end;
$$;
drop trigger if exists log_announcement_activity on public.notifications;
create trigger log_announcement_activity
  after insert or update or delete on public.notifications
  for each row execute function public.log_announcement_activity();

-- Booking approve/reject (status change) — guarded, table may differ.
do $$
begin
  if to_regclass('public.book_request') is not null then
    execute $fn$
      create or replace function public.log_booking_activity()
      returns trigger language plpgsql security definer
      set search_path = public, pg_temp as $body$
      begin
        if new.status::text is distinct from old.status::text then
          perform public.log_activity('booking.decide', 'book_request',
            new.id::text, jsonb_build_object(
              'from', old.status::text, 'to', new.status::text));
        end if;
        return new;
      end;
      $body$;
    $fn$;
    execute 'drop trigger if exists log_booking_activity on public.book_request';
    execute 'create trigger log_booking_activity after update on public.book_request
             for each row execute function public.log_booking_activity()';
  end if;
end $$;

-- Role change — skip if the RBAC guard trigger already logs it.
do $$
begin
  if not exists (select 1 from pg_trigger
                 where tgname = 'guard_profile_type_change'
                   and tgrelid = 'public.profiles'::regclass) then
    execute $fn$
      create or replace function public.log_role_activity()
      returns trigger language plpgsql security definer
      set search_path = public, pg_temp as $body$
      begin
        if new.type::text is distinct from old.type::text then
          perform public.log_activity('role.change', 'profiles',
            old.id::text, jsonb_build_object(
              'from', old.type::text, 'to', new.type::text));
        end if;
        return new;
      end;
      $body$;
    $fn$;
    execute 'drop trigger if exists log_role_activity on public.profiles';
    execute 'create trigger log_role_activity after update of type on public.profiles
             for each row execute function public.log_role_activity()';
  end if;
end $$;

-- Report / block — only when those tables exist live.
do $$
begin
  if to_regclass('public.content_reports') is not null then
    execute $fn$
      create or replace function public.log_report_activity()
      returns trigger language plpgsql security definer
      set search_path = public, pg_temp as $body$
      begin
        perform public.log_activity('report.create', 'content_reports',
          new.id::text, jsonb_build_object('reason', new.reason::text));
        return new;
      end;
      $body$;
    $fn$;
    execute 'drop trigger if exists log_report_activity on public.content_reports';
    execute 'create trigger log_report_activity after insert on public.content_reports
             for each row execute function public.log_report_activity()';
  end if;
  if to_regclass('public.user_blocks') is not null then
    execute $fn$
      create or replace function public.log_block_activity()
      returns trigger language plpgsql security definer
      set search_path = public, pg_temp as $body$
      begin
        if tg_op = 'INSERT' then
          perform public.log_activity('user.block', 'profiles',
            new.blocked_id::text, '{}'::jsonb);
          return new;
        else
          perform public.log_activity('user.unblock', 'profiles',
            old.blocked_id::text, '{}'::jsonb);
          return old;
        end if;
      end;
      $body$;
    $fn$;
    execute 'drop trigger if exists log_block_activity on public.user_blocks';
    execute 'create trigger log_block_activity after insert or delete on public.user_blocks
             for each row execute function public.log_block_activity()';
  end if;
end $$;

commit;

-- Daily purge when pg_cron is available; otherwise the purge inside
-- log_activity() and the admin logs page keep retention at 30 days.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('calm-space-activity-log-purge', '17 3 * * *',
      'select public.purge_old_activity_logs()');
  end if;
exception when others then
  null;
end $$;
