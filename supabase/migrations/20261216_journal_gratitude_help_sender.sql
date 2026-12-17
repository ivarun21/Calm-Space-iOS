-- Every table connected to the app — Calm Space.
-- 1. journal_entries + gratitude_entries: journal/gratitude lived
--    only on the phone, so the tables stayed empty and entries
--    never followed the account. Owner-only RLS: nobody else,
--    not even admins, can read another user's journal.
-- 2. help.sender_id / sender_name: help rows carried no sender,
--    so admins could not tell who asked or reply. sender_type
--    existed but the app never wrote it; it does now.
-- Standalone + idempotent.

begin;

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  text text not null check (char_length(text) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entry_date)
);

-- In case the table pre-dates these columns.
alter table public.journal_entries add column if not exists entry_date date;
alter table public.journal_entries add column if not exists text text;
alter table public.journal_entries add column if not exists created_at timestamptz not null default now();
alter table public.journal_entries add column if not exists updated_at timestamptz not null default now();

create unique index if not exists journal_entries_user_date_uidx
  on public.journal_entries (user_id, entry_date);

alter table public.journal_entries enable row level security;
revoke all on table public.journal_entries from anon, authenticated;
grant select, insert, update, delete on table public.journal_entries to authenticated;

drop policy if exists "journal_entries_own" on public.journal_entries;
create policy "journal_entries_own" on public.journal_entries
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create table if not exists public.gratitude_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_date date not null,
  items text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entry_date)
);

alter table public.gratitude_entries add column if not exists entry_date date;
alter table public.gratitude_entries add column if not exists items text[] not null default '{}';
alter table public.gratitude_entries add column if not exists created_at timestamptz not null default now();
alter table public.gratitude_entries add column if not exists updated_at timestamptz not null default now();

create unique index if not exists gratitude_entries_user_date_uidx
  on public.gratitude_entries (user_id, entry_date);

alter table public.gratitude_entries enable row level security;
revoke all on table public.gratitude_entries from anon, authenticated;
grant select, insert, update, delete on table public.gratitude_entries to authenticated;

drop policy if exists "gratitude_entries_own" on public.gratitude_entries;
create policy "gratitude_entries_own" on public.gratitude_entries
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Help sender identity (nullable: pre-login help stays anonymous).
alter table public.help add column if not exists sender_id uuid;
alter table public.help add column if not exists sender_name text;
alter table public.help add column if not exists sender_type text;

commit;

-- Fill columns the app shows but nothing populated:
-- book_request student_email / student_course / user_name, and
-- community user_id (registration number) on admin posts/comments.
begin;

alter table public.book_request add column if not exists student_email text;
alter table public.book_request add column if not exists student_course text;
alter table public.book_request add column if not exists user_name text;
alter table public.book_request add column if not exists notes text;
alter table public.book_request add column if not exists reason text;
alter table public.community_post add column if not exists user_id text;
alter table public.post_comment add column if not exists user_id text;

create or replace function public.fill_book_request_student()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  select coalesce(new.student_email, p.email),
         coalesce(new.student_course::text, p.course::text),
         coalesce(new.user_name, new.student_name, p.name),
         coalesce(new.student_name, p.name)
    into new.student_email, new.student_course, new.user_name, new.student_name
    from public.profiles p where p.id = new.student_id;
  return new;
exception when others then return new;
end $$;
revoke all on function public.fill_book_request_student() from public, anon, authenticated;
drop trigger if exists fill_book_request_student on public.book_request;
create trigger fill_book_request_student
  before insert on public.book_request
  for each row execute function public.fill_book_request_student();

-- Backfill existing bookings.
update public.book_request b set
  student_email = coalesce(b.student_email, p.email),
  student_course = coalesce(b.student_course::text, p.course::text),
  user_name = coalesce(b.user_name, b.student_name, p.name)
from public.profiles p
where p.id = b.student_id
  and (b.student_email is null or b.student_course is null or b.user_name is null);

create or replace function public.fill_community_user_id()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.user_id is null and new.profile_id is not null then
    select p.registration_number::bigint into new.user_id
      from public.profiles p where p.id = new.profile_id;
  end if;
  return new;
exception when others then return new;
end $$;
revoke all on function public.fill_community_user_id() from public, anon, authenticated;
drop trigger if exists fill_community_user_id on public.community_post;
create trigger fill_community_user_id
  before insert on public.community_post
  for each row execute function public.fill_community_user_id();
drop trigger if exists fill_community_user_id on public.post_comment;
create trigger fill_community_user_id
  before insert on public.post_comment
  for each row execute function public.fill_community_user_id();

update public.community_post c set user_id = p.registration_number::bigint
from public.profiles p where p.id = c.profile_id and c.user_id is null;
update public.post_comment c set user_id = p.registration_number::bigint
from public.profiles p where p.id = c.profile_id and c.user_id is null;

commit;
