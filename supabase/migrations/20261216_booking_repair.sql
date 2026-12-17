-- Booking repair — Calm Space.
-- Device test: session book nahi ho raha, "Unable to book" aa raha
-- hai. Purana RPC kai jagah atak sakta tha: slot ki date/start_time/
-- owner id column ka type legacy schema mein text ho to seedha
-- barabar-wala compare error deta hai; slot sirf registration number
-- se mila ho (owner id purana/alag) to INVALID_SLOT; expert ka
-- registration number na ho to khaali string numeric column mein
-- girti hai; student ka registration number profile mein na ho to
-- poori booking ruk jati hai. Ye standalone migration:
--   1. book_request / schedule ke zaroori column pakke karti hai;
--   2. book_legacy_session dobara likhti hai — har compare text par,
--      slot apne owner se claim hota hai, naam/registration profile
--      se aata hai, khaali registration kabhi insert nahi hota;
--   3. book_request par participant-only policy pakki karti hai
--      (student apni booking padhe/reason likhe, expert/peer apni).
-- Idempotent; koi booking/slot row delete nahi hota.

begin;

create table if not exists public.booking_commands (
  idempotency_key uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.book_request
  add column if not exists idempotency_key uuid,
  add column if not exists booking_mode text,
  add column if not exists session_type text,
  add column if not exists notes text,
  add column if not exists reason text,
  add column if not exists student_email text,
  add column if not exists student_course text,
  add column if not exists user_name text;

alter table public.expert_schedule
  add column if not exists booked_by text,
  add column if not exists updated_at timestamptz;
alter table public.student_schedule
  add column if not exists booked_by text,
  add column if not exists updated_at timestamptz;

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
  v_student_email text;
  v_student_course text;
  v_owner_id text;
  v_owner_reg text;
  v_available boolean;
  v_booked boolean;
  v_booked_by text;
  v_slot_date text;
  v_slot_time text;
  v_provider_id uuid;
  v_provider_name text;
  v_provider_reg text := nullif(btrim(coalesce(p_expert_registration_number, '')), '');
  v_request_id text;
  v_result jsonb;
  v_parts text[];
  v_hour int;
  v_minute int;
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

  -- Student identity always comes from the profile, never the
  -- client. A missing registration number no longer blocks the
  -- booking (0 placeholder, filled later from the profile).
  select coalesce(nullif(btrim(name), ''), 'User'),
         coalesce(registration_number, 0),
         email, course
    into v_student_name, v_student_reg, v_student_email, v_student_course
  from public.profiles
  where id = p_student_id;
  if v_student_name is null then
    raise exception 'STUDENT_PROFILE_INCOMPLETE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_type || ':' || p_slot_id, 0));

  select result into v_existing
  from public.booking_commands
  where idempotency_key = p_idempotency_key and student_id = p_student_id;
  if v_existing is not null then return v_existing; end if;

  -- Lock the requested slot. Every compare is text-on-text: legacy
  -- date/start_time/owner columns may be text, time or uuid, and a
  -- typed compare against the wrong type errors the whole booking.
  if p_type = 'PEER' then
    select peer_id::text, peer_registration_number::text,
           is_available, is_booked, booked_by::text,
           left(date::text, 10), start_time::text
      into v_owner_id, v_owner_reg, v_available, v_booked,
           v_booked_by, v_slot_date, v_slot_time
    from public.student_schedule
    where id::text = p_slot_id
    for update;
  else
    select expert_id::text, expert_registration_number::text,
           is_available, is_booked, booked_by::text,
           left(date::text, 10), start_time::text
      into v_owner_id, v_owner_reg, v_available, v_booked,
           v_booked_by, v_slot_date, v_slot_time
    from public.expert_schedule
    where id::text = p_slot_id
    for update;
  end if;

  if not found or v_slot_date <> p_date::text
    or v_available is false or v_booked is true
    or (v_booked_by is not null and btrim(v_booked_by) <> '') then
    raise exception 'INVALID_SLOT';
  end if;

  -- Slot time may be "09:00:00", "9:00" or "9:00 AM"; normalize
  -- before comparing with the requested time.
  v_parts := regexp_match(
    btrim(coalesce(v_slot_time, '')),
    '^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$');
  if v_parts is null then
    raise exception 'INVALID_SLOT';
  end if;
  v_hour := v_parts[1]::int;
  v_minute := v_parts[2]::int;
  if upper(coalesce(v_parts[3], '')) = 'PM' and v_hour < 12 then
    v_hour := v_hour + 12;
  elsif upper(coalesce(v_parts[3], '')) = 'AM' and v_hour = 12 then
    v_hour := 0;
  end if;
  if v_hour <> extract(hour from p_time)::int
    or v_minute <> extract(minute from p_time)::int then
    raise exception 'INVALID_SLOT';
  end if;

  -- The slot's own owner is the provider. Accept the tapped card's
  -- id, or a registration-number match (legacy rows loaded by
  -- registration may carry an older owner id).
  if v_owner_id is not null and btrim(v_owner_id) <> '' then
    if v_owner_id <> p_expert_id::text
      and (v_provider_reg is null or v_owner_reg is null
           or v_owner_reg <> v_provider_reg) then
      raise exception 'INVALID_SLOT';
    end if;
    begin
      v_provider_id := v_owner_id::uuid;
    exception when others then
      v_provider_id := p_expert_id;
    end;
  else
    v_provider_id := p_expert_id;
  end if;

  if v_provider_id = p_student_id then
    raise exception 'INVALID_BOOKING';
  end if;

  select coalesce(nullif(btrim(name), ''), nullif(btrim(p_expert_name), ''), 'Expert'),
         coalesce(v_provider_reg, nullif(btrim(v_owner_reg), ''),
                  registration_number::text)
    into v_provider_name, v_provider_reg
  from public.profiles
  where id = v_provider_id;
  if v_provider_name is null then
    -- Provider profile missing (legacy slot): still book against the
    -- slot owner with the name the student saw.
    v_provider_name := coalesce(nullif(btrim(p_expert_name), ''), 'Expert');
    v_provider_reg := coalesce(v_provider_reg, nullif(btrim(v_owner_reg), ''));
  end if;

  insert into public.book_request (
    student_id, student_name, student_registration_number,
    student_email, student_course, user_name,
    expert_id, expert_name, expert_registration_number,
    session_date, session_time, booking_mode, status, session_type,
    idempotency_key
  ) values (
    p_student_id, v_student_name, v_student_reg,
    v_student_email, v_student_course, v_student_name,
    v_provider_id, v_provider_name, coalesce(v_provider_reg, '0'),
    p_date, p_time, p_mode, 'pending',
    case when p_type = 'PEER' then 'peer_listener' else 'expert' end,
    p_idempotency_key
  ) returning id::text into v_request_id;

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
  -- Same idempotency key already booked: return that booking
  -- instead of failing the retry.
  select result into v_existing
  from public.booking_commands
  where idempotency_key = p_idempotency_key and student_id = p_student_id;
  if v_existing is not null then return v_existing; end if;
  raise exception 'SLOT_ALREADY_BOOKED';
end;
$$;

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

-- Participant-only access to bookings (student reads own + writes
-- the reason; expert/peer reads and approves/rejects own). Added
-- only when missing; existing policies are left alone.
alter table public.book_request enable row level security;
grant select, update on table public.book_request to authenticated;
grant select on table public.expert_schedule to authenticated;
grant select on table public.student_schedule to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'book_request'
                   and policyname = 'book_request_select_participant') then
    create policy "book_request_select_participant" on public.book_request
      for select to authenticated
      using (student_id::text = (select auth.uid())::text
             or expert_id::text = (select auth.uid())::text);
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'book_request'
                   and policyname = 'book_request_update_participant') then
    create policy "book_request_update_participant" on public.book_request
      for update to authenticated
      using (student_id::text = (select auth.uid())::text
             or expert_id::text = (select auth.uid())::text)
      with check (student_id::text = (select auth.uid())::text
                  or expert_id::text = (select auth.uid())::text);
  end if;
end $$;

commit;
