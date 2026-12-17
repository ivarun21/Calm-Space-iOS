-- =====================================================================
-- Calm Space — RBAC + Clark-Wilson + Biba integrity + input limits
-- Apply AFTER 20261214_rls_hardening.sql (needs is_admin() /
-- my_profile_type()). Idempotent; safe to re-run. Backup first.
--
-- MFA note: TOTP authenticator MFA is a Supabase Auth feature, not SQL.
-- Enable it in the dashboard: Authentication -> Sign In / Providers ->
-- Multi-Factor Authentication (TOTP). The app already enrolls factors
-- and gates sign-in on the 6-digit code once a factor is verified.
--
-- What this adds:
--  * has_role(...) helper mirroring lib/rbac.ts permission matrix.
--  * audit_log: append-only trail. Users insert only their own rows,
--    only admins read, nobody updates/deletes through the API.
--  * Clark-Wilson: profile type changes only by an admin who is not
--    the target (separation of duties); booking status may only move
--    through well-formed transitions; both are audit-logged by
--    triggers even if a modified client skips the app checks.
--  * Biba: a non-admin can never raise their own integrity level
--    (type) — "no write up" enforced in the database.
--  * Input validation repeated as CHECK constraints (NOT VALID, so
--    existing rows never block the migration; new/updated rows are
--    enforced immediately).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- RBAC helper
-- ---------------------------------------------------------------------
create or replace function public.has_role(roles text[])
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.my_profile_type() = any (roles);
$$;
revoke all on function public.has_role(text[]) from public, anon;
grant execute on function public.has_role(text[]) to authenticated;

-- ---------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null check (char_length(action) between 1 and 80),
  target_type text not null check (char_length(target_type) between 1 and 80),
  target_id text check (target_id is null or char_length(target_id) <= 128),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_actor_created_idx
  on public.audit_log (actor_id, created_at desc);
create index if not exists audit_log_created_idx
  on public.audit_log (created_at desc);

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon;
grant select, insert on table public.audit_log to authenticated;

drop policy if exists "audit_log_insert_own" on public.audit_log;
create policy "audit_log_insert_own" on public.audit_log
  for insert to authenticated
  with check (actor_id = auth.uid());

drop policy if exists "audit_log_select_admin" on public.audit_log;
create policy "audit_log_select_admin" on public.audit_log
  for select to authenticated
  using (public.is_admin());
-- No UPDATE/DELETE policies: the trail cannot be rewritten via the API.

-- ---------------------------------------------------------------------
-- Clark-Wilson + Biba: profile type (integrity level) guard
-- Only an admin may change a type, never their own. Service-role /
-- trigger contexts (auth.uid() is null) are left alone so signup and
-- admin tooling keep working.
-- ---------------------------------------------------------------------
create or replace function public.guard_profile_type_change()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.type is distinct from old.type and auth.uid() is not null then
    if not public.is_admin() then
      raise exception 'Only an admin can change a user role';
    end if;
    if auth.uid() = old.id then
      raise exception 'You cannot change your own role';
    end if;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'role.change', 'profiles', old.id::text,
            jsonb_build_object('from', old.type::text, 'to', new.type::text));
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_type_change on public.profiles;
create trigger guard_profile_type_change
  before update of type on public.profiles
  for each row execute function public.guard_profile_type_change();

-- ---------------------------------------------------------------------
-- Clark-Wilson: booking status state machine + audit
-- pending -> approved/rejected/cancelled
-- approved -> complete/cancelled/rejected
-- rejected/complete/cancelled are final.
-- ---------------------------------------------------------------------
create or replace function public.guard_booking_transition()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  allowed boolean;
begin
  if new.status is distinct from old.status then
    allowed := case lower(old.status::text)
      when 'pending'  then lower(new.status::text) in ('approved', 'rejected', 'cancelled')
      when 'approved' then lower(new.status::text) in ('complete', 'cancelled', 'rejected')
      else false
    end;
    if not allowed then
      raise exception 'Invalid booking status change: % -> %', old.status, new.status;
    end if;
    if auth.uid() is not null then
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'booking.decide', 'book_request', old.id::text,
              jsonb_build_object('from', lower(old.status::text), 'to', lower(new.status::text)));
    end if;
  end if;
  return new;
end;
$$;

do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name = 'book_request') then
    drop trigger if exists guard_booking_transition on public.book_request;
    create trigger guard_booking_transition
      before update of status on public.book_request
      for each row execute function public.guard_booking_transition();
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Input length limits as CHECK constraints (defense in depth).
-- Guarded per column so a missing/renamed column never fails the run.
-- NOT VALID: existing rows are not scanned, new writes are enforced.
-- ---------------------------------------------------------------------
do $$
declare
  spec record;
begin
  for spec in
    select * from (values
      ('messages', 'message', 4000),
      ('community_post', 'content', 5000),
      ('post_comment', 'content', 2000),
      ('notifications', 'title', 120),
      ('notifications', 'message', 2000),
      ('help', 'message', 2000),
      ('mood_entries', 'notes', 280),
      ('profiles', 'name', 100),
      ('profiles', 'email', 254)
    ) as t(table_name, column_name, max_len)
  loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public'
                 and table_name = spec.table_name
                 and column_name = spec.column_name
                 and data_type in ('text', 'character varying')) then
      begin
        execute format(
          'alter table public.%I add constraint %I check (%I is null or char_length(%I) <= %s) not valid',
          spec.table_name,
          spec.table_name || '_' || spec.column_name || '_length_check',
          spec.column_name, spec.column_name, spec.max_len);
      exception when duplicate_object then
        null; -- already added on a previous run
      end;
    end if;
  end loop;
end $$;

commit;
