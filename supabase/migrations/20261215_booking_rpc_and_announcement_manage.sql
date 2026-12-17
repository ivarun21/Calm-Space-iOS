-- Booking without the edge function + announcement edit policy.
-- Apply after 20261215_booking_cast_and_sos_location.sql and
-- 20261215_announcements.sql. Idempotent.
--
-- 1. book_session_as_student: authenticated wrapper so booking still
--    works when the book-session edge function is not deployed. The
--    student id always comes from auth.uid(), never from the client;
--    slot claim + idempotency stay inside book_legacy_session.
begin;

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

-- 2. Experts/admins may edit only their own announcements; authorship
--    cannot be transferred by an update.
drop policy if exists "notifications_update_author" on public.notifications;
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
    and exists (
      select 1 from public.profiles
      where id = auth.uid()
        and type::text = sender_type::text
        and type::text in ('EXPERT', 'ADMIN')
    )
  );

-- 3. One slot per provider/date/start time, so auto-generation from two
--    devices cannot duplicate. Guarded: skipped if old duplicates exist
--    (clean those first, then re-run).
do $$
begin
  create unique index if not exists student_schedule_peer_date_start_uidx
    on public.student_schedule (peer_registration_number, date, start_time);
exception when others then
  raise notice 'student_schedule unique index skipped: %', sqlerrm;
end $$;

do $$
begin
  create unique index if not exists expert_schedule_expert_date_start_uidx
    on public.expert_schedule (expert_registration_number, date, start_time);
exception when others then
  raise notice 'expert_schedule unique index skipped: %', sqlerrm;
end $$;

commit;
