-- Announcements (notifications table) — Calm Space.
-- The app queries public.notifications, but no migration ever created
-- the table or a read policy for it, so the student home card failed
-- with "Announcements could not be loaded" wherever the table/policy
-- was missing. Idempotent and safe to apply before or after the RLS
-- hardening migration; policies here replace the hardening ones.
-- Live receiver_type is an enum with no 'ADMIN' value, so comparisons
-- cast to text and there is no admin audience (admins read all).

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

-- Columns the app reads/writes, in case the table pre-dates them.
alter table public.notifications add column if not exists sender_name text not null default '';
alter table public.notifications add column if not exists sender_type text not null default 'EXPERT';
alter table public.notifications add column if not exists receiver_type text not null default 'ALL';
alter table public.notifications add column if not exists priority text not null default 'MEDIUM';
alter table public.notifications add column if not exists is_read boolean not null default false;
alter table public.notifications add column if not exists created_at timestamptz not null default now();

create index if not exists notifications_receiver_created_idx
  on public.notifications (receiver_type, created_at desc);

alter table public.notifications enable row level security;
revoke all on table public.notifications from anon;
grant select, insert, update, delete on table public.notifications to authenticated;

-- Recipients read by audience; authors and admins read everything.
-- Audience names are plural in the data (STUDENTS/PEERS/EXPERTS);
-- map explicitly instead of appending 'S' (ADMIN would become ADMINS).
drop policy if exists "notifications_select_audience" on public.notifications;
create policy "notifications_select_audience" on public.notifications
  for select to authenticated
  using (
    sender_id = auth.uid()
    or receiver_type::text = 'ALL'
    or receiver_type::text = case (
      select type::text from public.profiles where id = auth.uid()
    )
      when 'STUDENT' then 'STUDENTS'
      when 'PEER' then 'PEERS'
      when 'EXPERT' then 'EXPERTS'
      else 'ALL'
    end
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and type::text = 'ADMIN'
    )
  );

-- Only EXPERT/ADMIN profiles may publish, as themselves.
drop policy if exists "notifications_insert_author" on public.notifications;
create policy "notifications_insert_author" on public.notifications
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.profiles
      where id = auth.uid()
        and type::text = sender_type::text
        and type::text in ('EXPERT', 'ADMIN')
    )
  );

drop policy if exists "notifications_delete_author" on public.notifications;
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
