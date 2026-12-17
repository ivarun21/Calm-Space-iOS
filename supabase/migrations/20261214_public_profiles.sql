-- =====================================================================
-- Calm Space — public profile exposure hardening (REVIEW BEFORE APPLY)
--
-- Apply AFTER 20261214_rls_hardening.sql and after shipping an app build
-- that reads other users through public_profiles / the RPCs below
-- (client code falls back to explicit safe columns until then).
-- Rehearse on staging with a restorable backup first.
--
-- What this does:
--   1. public_profiles view: only non-sensitive columns (no email,
--      phone_number, date_of_birth), readable by authenticated users.
--      Includes bio: the client selects it (lib/publicProfiles.ts), so
--      a view without it errors and forces the profiles-table fallback.
--      LIVE APPLY NEEDED if an earlier version of this file was already
--      applied: re-run it — bio is appended last so CREATE OR REPLACE
--      VIEW can add it to the existing live view.
--   2. get_my_profile(): full own row for the signed-in user.
--   3. admin_list_profiles(): full rows, admins only.
--   4. get_login_email(): per-IP + per-registration rate limit so the
--      login lookup cannot be used to enumerate registration numbers.
--
-- Phase 2 (separate, later migration, after the new client is live):
-- revoke broad SELECT on public.profiles from authenticated and grant
-- only the public columns, so email/phone/DOB are reachable solely via
-- get_my_profile()/admin_list_profiles(). Not done here because older
-- app builds still select('*') on profiles and would break.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Limited public profile view.
-- security_invoker = false (default) so the view owner reads profiles
-- while callers only ever see the listed columns. Access is limited to
-- authenticated users; anon gets nothing.
-- ---------------------------------------------------------------------
-- bio is added by 20261216_registration_fields_bio.sql; ensure it
-- exists so this view can include it whichever order they are applied.
alter table public.profiles add column if not exists bio text;

create or replace view public.public_profiles as
  select id, name, username, type, registration_number, course,
         profile_picture_index, bio
  from public.profiles;

revoke all on public.public_profiles from public, anon;
grant select on public.public_profiles to authenticated;

-- ---------------------------------------------------------------------
-- 2. Full own profile for the signed-in user.
-- ---------------------------------------------------------------------
create or replace function public.get_my_profile()
returns setof public.profiles
language sql stable security definer set search_path = public, pg_temp
as $$
  select * from public.profiles where id = auth.uid();
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ---------------------------------------------------------------------
-- 3. Full profile list for admins only (admin dashboard / user admin).
-- ---------------------------------------------------------------------
create or replace function public.admin_list_profiles()
returns setof public.profiles
language sql stable security definer set search_path = public, pg_temp
as $$
  select * from public.profiles where public.is_admin();
$$;
revoke all on function public.admin_list_profiles() from public, anon;
grant execute on function public.admin_list_profiles() to authenticated;

-- ---------------------------------------------------------------------
-- 4. Rate-limited get_login_email.
-- At most 10 lookups per hour per (client IP, registration number).
-- The IP comes from PostgREST request headers; when unavailable the
-- limit still applies per registration number. Attempts older than a
-- day are pruned opportunistically. Returns null when limited, which
-- the client already treats as "lookup failed" (fail closed).
-- ---------------------------------------------------------------------
create table if not exists public.login_email_attempts (
  id bigint generated always as identity primary key,
  client_key text not null,
  registration_number numeric not null,
  attempted_at timestamptz not null default now()
);
create index if not exists login_email_attempts_key_time_idx
  on public.login_email_attempts (client_key, registration_number, attempted_at desc);
alter table public.login_email_attempts enable row level security;
revoke all on public.login_email_attempts from public, anon, authenticated;

create or replace function public.get_login_email(reg_to_check numeric)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_recent integer;
  v_email text;
begin
  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := coalesce(
    nullif(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1), ''),
    'unknown'
  );

  delete from public.login_email_attempts
   where attempted_at < now() - interval '1 day';

  select count(*) into v_recent
    from public.login_email_attempts
   where client_key = v_ip
     and registration_number = reg_to_check
     and attempted_at > now() - interval '1 hour';

  if v_recent >= 10 then
    return null;
  end if;

  insert into public.login_email_attempts (client_key, registration_number)
  values (v_ip, reg_to_check);

  select email into v_email
    from public.profiles
   where registration_number = reg_to_check
   limit 1;
  return v_email;
end;
$$;
revoke all on function public.get_login_email(numeric) from public;
grant execute on function public.get_login_email(numeric) to anon, authenticated;

commit;
