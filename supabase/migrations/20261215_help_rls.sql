-- Help requests RLS — Calm Space.
-- Device test: sending from the Help button failed with
-- "new row violates row level security policy for table help".
-- The insert policy only existed inside 20261214_rls_hardening.sql,
-- which has not been applied to the live project yet, so the live
-- help table has RLS on with no policy letting anyone insert.
-- This standalone migration fixes just the help table and is safe to
-- apply before or after the RLS hardening migration (same policy
-- names and rules, recreated idempotently). It does not depend on
-- the hardening helpers (is_admin), which may not exist yet.

begin;

create table if not exists public.help (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  sender_type text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Columns the app reads/writes, in case the table pre-dates them.
alter table public.help add column if not exists sender_type text;
alter table public.help add column if not exists created_at timestamptz not null default now();
alter table public.help add column if not exists updated_at timestamptz not null default now();

create index if not exists help_created_idx
  on public.help (created_at desc);

alter table public.help enable row level security;
revoke all on table public.help from anon, authenticated;
grant insert on table public.help to anon, authenticated;
grant select, delete on table public.help to authenticated;

-- Drop whatever policies the live table happens to have (unknown
-- legacy names included) so the final set below is deterministic
-- and no old permissive read policy can leak help messages.
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'help'
  loop
    execute format('drop policy if exists %I on public.help', pol.policyname);
  end loop;
end $$;

-- Anyone may submit a request: the Help screen is reachable before
-- login (login/registration problems), and signed-in users use the
-- same screen. The client never reads the row back (no RETURNING).
create policy "help_insert_anyone" on public.help
  for insert to anon, authenticated
  with check (char_length(message) between 1 and 2000);

-- Only admins may read or delete help requests.
create policy "help_select_admin" on public.help
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and type::text = 'ADMIN'
    )
  );

create policy "help_delete_admin" on public.help
  for delete to authenticated
  using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and type::text = 'ADMIN'
    )
  );

commit;

-- Admin settings subscribes to help changes; without the
-- publication entry the list only updates on manual refresh.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'help'
  ) then
    alter publication supabase_realtime add table public.help;
  end if;
end $$;
