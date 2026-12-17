-- SOS location sharing — Calm Space.
-- Device test: sharing failed with "your location was not confirmed
-- as saved". The client no longer sends shared_at (the database is
-- meant to stamp it) and reads the inserted id back, but the live
-- project has neither the shared_at default from
-- 20261215_booking_cast_and_sos_location.sql nor the insert/select
-- policies from 20261214_rls_hardening.sql — neither migration has
-- been applied live yet. This standalone migration fixes only
-- student_locations and is safe before or after both (same helper
-- and policy names, recreated idempotently). No rows are touched.

begin;

-- Helpers (identical to the RLS hardening versions).
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text = 'ADMIN'
  );
$$;

create or replace function public.my_registration_number()
returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select registration_number from public.profiles where id = auth.uid();
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_registration_number() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_registration_number() to authenticated;

create table if not exists public.student_locations (
  id uuid primary key default gen_random_uuid(),
  student_reg numeric not null,
  student_name text,
  latitude double precision not null,
  longitude double precision not null,
  address text,
  is_emergency boolean not null default true,
  status text not null default 'active',
  shared_at timestamptz not null default now()
);

-- Columns the app reads/writes, in case the table pre-dates them.
alter table public.student_locations add column if not exists student_name text;
alter table public.student_locations add column if not exists address text;
alter table public.student_locations add column if not exists is_emergency boolean not null default true;
alter table public.student_locations add column if not exists status text not null default 'active';
alter table public.student_locations add column if not exists shared_at timestamptz not null default now();

-- The database stamps the share time; clients do not send it.
alter table public.student_locations
  alter column shared_at set default now();

create index if not exists student_locations_shared_idx
  on public.student_locations (shared_at desc);

alter table public.student_locations enable row level security;
revoke all on table public.student_locations from anon;
grant select, insert, update, delete on table public.student_locations to authenticated;

-- Drop whatever policies the live table happens to have (unknown
-- legacy names included) so the final set below is deterministic
-- and no old permissive read policy can leak SOS locations.
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'student_locations'
  loop
    execute format('drop policy if exists %I on public.student_locations', pol.policyname);
  end loop;
end $$;

-- A signed-in user may share only their own location, with sane
-- coordinates. Registration number must match their profile.
create policy "student_locations_insert_own" on public.student_locations
  for insert to authenticated
  with check (
    student_reg::text = public.my_registration_number()::text
    and latitude between -90 and 90
    and longitude between -180 and 180
  );

-- Admins read every SOS row; a user may read back only their own
-- (the client confirms the save by reading the inserted id).
create policy "student_locations_select_admin" on public.student_locations
  for select to authenticated
  using (
    public.is_admin()
    or student_reg::text = public.my_registration_number()::text
  );

-- Admins may resolve rows; a user may only deactivate their own
-- active rows when a fresh share supersedes them.
create policy "student_locations_update_admin" on public.student_locations
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "student_locations_update_own_inactive" on public.student_locations
  for update to authenticated
  using (
    student_reg::text = public.my_registration_number()::text
    and status = 'active'
  )
  with check (
    student_reg::text = public.my_registration_number()::text
    and status = 'inactive'
  );

create policy "student_locations_delete_own_or_admin" on public.student_locations
  for delete to authenticated
  using (
    public.is_admin()
    or student_reg::text = public.my_registration_number()::text
  );

commit;

-- Admin location screen subscribes to new SOS rows.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'student_locations'
  ) then
    alter publication supabase_realtime add table public.student_locations;
  end if;
end $$;
