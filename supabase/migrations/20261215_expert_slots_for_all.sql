-- Expert slots for everyone + booking without registration number.
-- Device test: some psychologists showed no slots at all (auto-slots
-- only ran when that expert opened the app), booking failed with
-- "service unavailable", and experts whose profile has no
-- registration number could not be booked. This migration:
--   1. recreates the booking RPCs with registration number optional
--      (derived from the provider profile) and legacy NULL
--      is_available treated as available;
--   2. generates default slots (8,9,10,11,12,2,3; 50 minutes) for
--      EVERY expert and peer profile for the next 30 days, skipping
--      times that already exist and dates the owner cleared.
-- Idempotent, deletes nothing. Apply after
-- 20261215_booking_standalone.sql (or instead of it).

begin;

create table if not exists public.booking_commands (
  idempotency_key uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default now()
);

create or replace function public.book_legacy_session(
  p_student_id uuid,
  p_expert_id uuid,
  p_slot_id text,
  p_expert_registration_number text,
  p_expert_name text,
  p_date date,
  p_time time,
  p_mode text,
  p_type text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing jsonb;
  v_student_name text;
  v_student_reg bigint;
  v_provider_name text;
  v_available boolean;
  v_booked boolean;
  v_request_id uuid;
  v_result jsonb;
  v_provider_reg text := nullif(btrim(coalesce(p_expert_registration_number, '')), '');
begin
  if p_student_id is null or p_expert_id is null
    or p_idempotency_key is null or p_date is null or p_time is null
    or p_type is null or p_type not in ('PEER', 'EXPERT')
    or p_slot_id is null or btrim(p_slot_id) = ''
    or (p_mode is not null and p_mode not in ('online', 'offline')) then
    raise exception 'INVALID_BOOKING';
  end if;

  select result into v_existing
  from public.booking_commands
  where idempotency_key = p_idempotency_key and student_id = p_student_id;
  if v_existing is not null then return v_existing; end if;

  -- Slots are Asia/Kolkata wall-clock times; never book a past slot.
  if (p_date + p_time) <= (now() at time zone 'Asia/Kolkata') then
    raise exception 'INVALID_BOOKING';
  end if;

  -- The legacy book_request table requires these student fields.
  -- Never trust a client-supplied student identity.
  select name, registration_number into v_student_name, v_student_reg
  from public.profiles
  where id = p_student_id and type::text = 'STUDENT';
  if v_student_name is null or v_student_reg is null then
    raise exception 'STUDENT_PROFILE_INCOMPLETE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_slot_id, 0));

  -- Recheck under the slot lock: concurrent retries must return the first
  -- result, rather than failing after the slot has already been reserved.
  select result into v_existing
  from public.booking_commands
  where idempotency_key = p_idempotency_key and student_id = p_student_id;
  if v_existing is not null then return v_existing; end if;

  -- Lock only the requested slot owned by the requested provider.
  if p_type = 'PEER' then
    select is_available, is_booked into v_available, v_booked
    from public.student_schedule
    where id::text = p_slot_id
      and peer_id = p_expert_id
      and (v_provider_reg is null or peer_registration_number is null
           or peer_registration_number::text = v_provider_reg)
      and date = p_date and start_time = p_time
    for update;
  else
    select is_available, is_booked into v_available, v_booked
    from public.expert_schedule
    where id::text = p_slot_id
      and expert_id = p_expert_id
      and (v_provider_reg is null or expert_registration_number is null
           or expert_registration_number::text = v_provider_reg)
      and date = p_date and start_time = p_time
    for update;
  end if;

  if not found or v_available is false or v_booked is true then
    raise exception 'INVALID_SLOT';
  end if;

  select name, coalesce(v_provider_reg, registration_number::text)
    into v_provider_name, v_provider_reg
  from public.profiles where id = p_expert_id;
  if v_provider_name is null then raise exception 'INVALID_SLOT'; end if;

  insert into public.book_request (
    student_id, student_name, student_registration_number,
    expert_id, expert_name, expert_registration_number,
    session_date, session_time, booking_mode, status, session_type,
    idempotency_key
  ) values (
    p_student_id, v_student_name, v_student_reg,
    p_expert_id, v_provider_name, coalesce(v_provider_reg, ''),
    p_date, p_time, p_mode, 'pending',
    case when p_type = 'PEER' then 'peer_listener' else 'expert' end,
    p_idempotency_key
  ) returning id into v_request_id;

  if p_type = 'PEER' then
    update public.student_schedule
    set is_available = false, is_booked = true,
        booked_by = p_student_id::text, updated_at = now()
    where id::text = p_slot_id;
  else
    update public.expert_schedule
    set is_available = false, is_booked = true,
        booked_by = p_student_id::text, updated_at = now()
    where id::text = p_slot_id;
  end if;

  v_result := jsonb_build_object(
    'id', v_request_id, 'status', 'pending',
    'idempotencyKey', p_idempotency_key
  );
  insert into public.booking_commands (idempotency_key, student_id, result)
  values (p_idempotency_key, p_student_id, v_result);
  return v_result;
exception when unique_violation then
  raise exception 'SLOT_ALREADY_BOOKED';
end;
$$;

-- Booking command history is exclusively a server-side idempotency store.
alter table public.booking_commands enable row level security;
revoke all on table public.booking_commands from public, anon, authenticated;
grant select, insert, update, delete on table public.booking_commands to service_role;

revoke all on function public.book_legacy_session(
  uuid, uuid, text, text, text, date, time, text, text, uuid
) from public, anon, authenticated;
grant execute on function public.book_legacy_session(
  uuid, uuid, text, text, text, date, time, text, text, uuid
) to service_role;

create or replace function public.book_session_as_student(
  p_expert_id uuid,
  p_slot_id text,
  p_expert_registration_number text,
  p_expert_name text,
  p_date date,
  p_time time,
  p_mode text,
  p_type text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'INVALID_BOOKING';
  end if;
  return public.book_legacy_session(
    auth.uid(), p_expert_id, p_slot_id, p_expert_registration_number,
    p_expert_name, p_date, p_time, p_mode, p_type, p_idempotency_key
  );
end;
$$;

revoke all on function public.book_session_as_student(
  uuid, text, text, text, date, time, text, text, uuid
) from public, anon;
grant execute on function public.book_session_as_student(
  uuid, text, text, text, date, time, text, text, uuid
) to authenticated;


-- Default slots for every expert/peer, next 30 days (Asia/Kolkata
-- dates). Existing rows and owner-cleared dates are never touched.
do $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into public.expert_schedule
    (expert_id, expert_name, expert_registration_number, date,
     start_time, end_time, is_available, is_booked)
  select p.id, p.name, p.registration_number::text, d.day::date,
         t.start_time, t.end_time, true, false
  from public.profiles p
  cross join generate_series(v_today, v_today + 29, interval '1 day') as d(day)
  cross join (values
    ('08:00'::time, '08:50'::time), ('09:00'::time, '09:50'::time),
    ('10:00'::time, '10:50'::time), ('11:00'::time, '11:50'::time),
    ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
    ('15:00'::time, '15:50'::time)
  ) as t(start_time, end_time)
  where p.type::text = 'EXPERT'
    and not exists (
      select 1 from public.expert_schedule s
      where s.expert_id = p.id and s.date = d.day::date
        and s.start_time = t.start_time
    )
    and not exists (
      select 1 from public.auto_slot_cleared_dates c
      where c.owner_id = p.id and c.date = d.day::date
    );

  insert into public.student_schedule
    (peer_id, peer_name, peer_registration_number, date,
     start_time, end_time, is_available, is_booked)
  select p.id, p.name, p.registration_number::text, d.day::date,
         t.start_time, t.end_time, true, false
  from public.profiles p
  cross join generate_series(v_today, v_today + 29, interval '1 day') as d(day)
  cross join (values
    ('08:00'::time, '08:50'::time), ('09:00'::time, '09:50'::time),
    ('10:00'::time, '10:50'::time), ('11:00'::time, '11:50'::time),
    ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
    ('15:00'::time, '15:50'::time)
  ) as t(start_time, end_time)
  where p.type::text = 'PEER'
    and not exists (
      select 1 from public.student_schedule s
      where s.peer_id = p.id and s.date = d.day::date
        and s.start_time = t.start_time
    )
    and not exists (
      select 1 from public.auto_slot_cleared_dates c
      where c.owner_id = p.id and c.date = d.day::date
    );
exception when undefined_table or undefined_column then
  -- auto_slot_cleared_dates arrives with its own migration; without
  -- it, slot generation above is skipped rather than failing.
  raise notice 'auto slot generation skipped: %', sqlerrm;
end $$;

commit;
