-- Login-by-registration-number — Calm Space.
-- Device test: correct password still could not sign in. The app
-- resolves a registration number to an email through the
-- get_login_email RPC, but that function only existed inside
-- 20261214_rls_hardening.sql / 20261214_public_profiles.sql, neither
-- of which has been applied to the live project yet. The RPC call
-- fails, the direct profiles fallback is blocked by RLS for anon
-- (empty result, no error), and the user just sees a generic
-- "check your credentials" message even with the right password.
-- This standalone migration creates only the rate-limited RPC and is
-- safe to apply before or after the hardening/public-profiles
-- migrations (same function, recreated idempotently; the later
-- public-profiles version is identical). Apply it FIRST, together
-- with 20261215_help_rls.sql, before the rest of the sequence.
-- Email login needs no migration and works without this.

begin;

-- Rate limit: at most 10 lookups per hour per (client IP,
-- registration number) so the lookup cannot enumerate accounts.
-- Returns null when limited; the client treats that as not found.
create table if not exists public.login_email_attempts (
  id bigint generated always as identity primary key,
  client_key text not null,
  registration_number numeric not null,
  attempted_at timestamptz not null default now()
);
create index if not exists login_email_attempts_key_time_idx
  on public.login_email_attempts (client_key, registration_number, attempted_at desc);
alter table public.login_email_attempts enable row level security;
revoke all on table public.login_email_attempts from public, anon, authenticated;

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
