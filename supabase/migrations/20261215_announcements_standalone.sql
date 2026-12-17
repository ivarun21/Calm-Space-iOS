-- Announcements standalone fix — Calm Space.
-- Device test: expert announcements did not reach the student panel,
-- and announcement edit/delete failed. The notifications table exists
-- live, but the policy set from 20261215_announcements.sql (and the
-- update policy in 20261215_booking_rpc_and_announcement_manage.sql)
-- was never applied, so legacy policies decide everything.
-- This file is idempotent, safe before or after the other announcement
-- migrations, and replaces every existing policy with the final set:
--   read   — by audience; peers are students too, so a PEER reads
--            ALL + STUDENTS + PEERS; authors read their own, admins all.
-- Live receiver_type is enum notification_receiver_type with NO 'ADMIN'
-- value (apply failed: invalid input value for enum ... "ADMIN"), so
-- there is no admin audience and every comparison casts to text first
-- so policy creation never coerces a literal into the enum.
--   insert — EXPERT/ADMIN only, as themselves.
--   update — author only, authorship cannot be transferred.
--   delete — author or admin.
-- No row or data is touched.

begin;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  sender_name text not null default '',
  sender_type text not null,
  receiver_type text not null default 'ALL',
  title text not null,
  message text not null,
  priority text not null default 'MEDIUM',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications add column if not exists sender_name text not null default '';
alter table public.notifications add column if not exists sender_type text not null default 'EXPERT';
alter table public.notifications add column if not exists receiver_type text not null default 'ALL';
alter table public.notifications add column if not exists priority text not null default 'MEDIUM';
alter table public.notifications add column if not exists is_read boolean not null default false;
alter table public.notifications add column if not exists created_at timestamptz not null default now();

create index if not exists notifications_receiver_created_idx
  on public.notifications (receiver_type, created_at desc);
create index if not exists notifications_sender_created_idx
  on public.notifications (sender_id, created_at desc);

alter table public.notifications enable row level security;
revoke all on table public.notifications from anon;
grant select, insert, update, delete on table public.notifications to authenticated;

-- Drop whatever policies the live table happens to have (unknown
-- legacy names included) so the final set below is deterministic.
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'notifications'
  loop
    execute format('drop policy if exists %I on public.notifications', pol.policyname);
  end loop;
end $$;

create policy "notifications_select_audience" on public.notifications
  for select to authenticated
  using (
    sender_id = auth.uid()
    or receiver_type::text = 'ALL'
    or exists (
      select 1 from public.profiles
      where id = auth.uid()
        and (
          type::text = 'ADMIN'
          or (type::text = 'STUDENT' and receiver_type::text = 'STUDENTS')
          or (type::text = 'PEER' and receiver_type::text in ('STUDENTS', 'PEERS'))
          or (type::text = 'EXPERT' and receiver_type::text = 'EXPERTS')
        )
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

create policy "notifications_update_author" on public.notifications
  for update to authenticated
  using (
    sender_id = auth.uid()
    and exists (
      select 1 from public.profiles
      where id = auth.uid() and type::text in ('EXPERT', 'ADMIN')
    )
  )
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

create policy "notifications_delete_author" on public.notifications
  for delete to authenticated
  using (
    sender_id = auth.uid()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and type::text = 'ADMIN'
    )
  );

commit;
