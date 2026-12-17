-- Role slot sync — Calm Space.
-- Varun: jab koi PEER/EXPERT bane (naya account ya role convert) to
-- agle 30 din ke default slot database mein apne aap ban jayein, aur
-- jab peer/expert se STUDENT demote ho to uske slot database se apne
-- aap delete ho jayein taaki jagah bache.
-- Standalone + idempotent. Client ensureAutoSlots() waisa hi chalta
-- hai: dono existing slot aur owner-cleared date chhod dete hain, is
-- liye takraav nahi hota (jo pehle bana, dusra use chhod deta hai).
-- Demote par suraksha: aane wali pending/approved booking pehle
-- 'cancelled' hoti hai (student ko latki hui booking nahi milti),
-- phir slot delete hote hain. Purani/complete booking history rehti
-- hai. Har kadam activity log mein likha jata hai (table ho to).

begin;

-- Server tombstone table (same as 20261215_auto_slot_cleared_dates;
-- repeated so this file stands alone).
create table if not exists public.auto_slot_cleared_dates (
  owner_id uuid not null,
  date date not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, date)
);
alter table public.auto_slot_cleared_dates enable row level security;
revoke all on table public.auto_slot_cleared_dates from anon, authenticated;
grant select, insert, delete on table public.auto_slot_cleared_dates to authenticated;
drop policy if exists "auto_slot_cleared_select_own" on public.auto_slot_cleared_dates;
create policy "auto_slot_cleared_select_own" on public.auto_slot_cleared_dates
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "auto_slot_cleared_insert_own" on public.auto_slot_cleared_dates;
create policy "auto_slot_cleared_insert_own" on public.auto_slot_cleared_dates
  for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "auto_slot_cleared_delete_own" on public.auto_slot_cleared_dates;
create policy "auto_slot_cleared_delete_own" on public.auto_slot_cleared_dates
  for delete to authenticated using (owner_id = auth.uid());

-- Default slot banana: ek profile ke liye agle 30 din (Asia/Kolkata),
-- 8,9,10,11,12,2,3 baje, 50 minute. Existing slot, owner-cleared
-- date aur aaj ke beet chuke time kabhi nahi bante.
create or replace function public.generate_provider_slots(
  p_id uuid, p_name text, p_reg text, p_type text
) returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
  v_made integer := 0;
begin
  if p_type = 'EXPERT' then
    insert into public.expert_schedule
      (expert_id, expert_name, expert_registration_number, date,
       start_time, end_time, is_available, is_booked)
    select p_id, p_name, p_reg, d.day::date,
           t.start_time, t.end_time, true, false
    from generate_series(v_today, v_today + 29, interval '1 day') as d(day)
    cross join (values
      ('08:00'::time, '08:50'::time), ('09:00'::time, '09:50'::time),
      ('10:00'::time, '10:50'::time), ('11:00'::time, '11:50'::time),
      ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
      ('15:00'::time, '15:50'::time)
    ) as t(start_time, end_time)
    where not (d.day::date = v_today and t.start_time <= v_now)
      and not exists (
        select 1 from public.expert_schedule s
        where s.expert_id = p_id and s.date = d.day::date
          and s.start_time = t.start_time)
      and not exists (
        select 1 from public.auto_slot_cleared_dates c
        where c.owner_id = p_id and c.date = d.day::date);
    get diagnostics v_made = row_count;
  elsif p_type = 'PEER' then
    insert into public.student_schedule
      (peer_id, peer_name, peer_registration_number, date,
       start_time, end_time, is_available, is_booked)
    select p_id, p_name, p_reg, d.day::date,
           t.start_time, t.end_time, true, false
    from generate_series(v_today, v_today + 29, interval '1 day') as d(day)
    cross join (values
      ('08:00'::time, '08:50'::time), ('09:00'::time, '09:50'::time),
      ('10:00'::time, '10:50'::time), ('11:00'::time, '11:50'::time),
      ('12:00'::time, '12:50'::time), ('14:00'::time, '14:50'::time),
      ('15:00'::time, '15:50'::time)
    ) as t(start_time, end_time)
    where not (d.day::date = v_today and t.start_time <= v_now)
      and not exists (
        select 1 from public.student_schedule s
        where s.peer_id = p_id and s.date = d.day::date
          and s.start_time = t.start_time)
      and not exists (
        select 1 from public.auto_slot_cleared_dates c
        where c.owner_id = p_id and c.date = d.day::date);
    get diagnostics v_made = row_count;
  end if;
  return v_made;
exception when undefined_table or undefined_column then
  return 0; -- schedule table abhi nahi hai to role change na ruke
end;
$$;
revoke all on function public.generate_provider_slots(uuid, text, text, text)
  from public, anon, authenticated;

-- Slot hatana: pehle aane wali pending/approved booking cancel, phir
-- us role ke saare slot delete. Booking history (purani/complete/
-- rejected) kabhi delete nahi hoti.
create or replace function public.remove_provider_slots(
  p_id uuid, p_type text
) returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_cancelled integer := 0;
  v_deleted integer := 0;
begin
  begin
    update public.book_request
       set status = 'cancelled'
     where expert_id = p_id
       and lower(status::text) in ('pending', 'approved')
       and session_date >= v_today
       and ((p_type = 'PEER' and session_type::text = 'peer_listener')
         or (p_type = 'EXPERT' and session_type::text = 'expert'));
    get diagnostics v_cancelled = row_count;
  exception when others then
    v_cancelled := 0; -- booking table alag ho to bhi slot saaf hon
  end;

  if p_type = 'EXPERT' then
    delete from public.expert_schedule where expert_id = p_id;
    get diagnostics v_deleted = row_count;
  elsif p_type = 'PEER' then
    delete from public.student_schedule where peer_id = p_id;
    get diagnostics v_deleted = row_count;
  end if;

  -- Activity log (table ho tabhi; log na bane to bhi kaam na ruke).
  begin
    insert into public.audit_log
      (actor_id, actor_name, actor_role, action, target_type, target_id, details)
    select coalesce(auth.uid(), p_id), p.name, p.type::text,
           'role.slots_removed', 'profiles', p_id::text,
           jsonb_build_object('from_role', p_type,
                              'slots_deleted', v_deleted,
                              'bookings_cancelled', v_cancelled)
      from public.profiles p where p.id = p_id;
  exception when others then null;
  end;

  return v_deleted;
exception when undefined_table or undefined_column then
  return 0;
end;
$$;
revoke all on function public.remove_provider_slots(uuid, text)
  from public, anon, authenticated;

-- Trigger: naya peer/expert account ya role badalte hi slot sync.
-- EXPERT->PEER / PEER->EXPERT par purane role ke slot hat-te hain aur
-- naye role ke bante hain. Naam/registration badle to slot par bhi
-- naya naam aa jata hai.
create or replace function public.sync_provider_slots_on_role()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.type::text in ('EXPERT', 'PEER') then
      perform public.generate_provider_slots(
        new.id, new.name, new.registration_number::text, new.type::text);
    end if;
    return new;
  end if;

  if old.type::text is distinct from new.type::text then
    if old.type::text in ('EXPERT', 'PEER') then
      perform public.remove_provider_slots(new.id, old.type::text);
    end if;
    if new.type::text in ('EXPERT', 'PEER') then
      perform public.generate_provider_slots(
        new.id, new.name, new.registration_number::text, new.type::text);
    end if;
  elsif new.type::text in ('EXPERT', 'PEER')
        and (old.name is distinct from new.name
             or old.registration_number is distinct from new.registration_number) then
    if new.type::text = 'EXPERT' then
      update public.expert_schedule
         set expert_name = new.name,
             expert_registration_number = new.registration_number::text
       where expert_id = new.id;
    else
      update public.student_schedule
         set peer_name = new.name,
             peer_registration_number = new.registration_number::text
       where peer_id = new.id;
    end if;
  end if;
  return new;
exception when others then
  -- Slot sync fail ho to bhi profile/role change kabhi na ruke;
  -- client ensureAutoSlots() agle login par slot bana dega.
  return new;
end;
$$;
revoke all on function public.sync_provider_slots_on_role()
  from public, anon, authenticated;

drop trigger if exists sync_provider_slots_on_role on public.profiles;
create trigger sync_provider_slots_on_role
  after insert or update of type, name, registration_number
  on public.profiles
  for each row execute function public.sync_provider_slots_on_role();

-- Ek baar ka sync (migration lagte hi):
-- 1. Jo pehle se peer/expert hain, unke 30 din ke slot pakke karo.
-- 2. Jo ab peer/expert nahi hain (pehle demote hue), unke bache hue
--    slot saaf karo — booking cancel wala surakshit tareeka hi chalega.
do $$
declare p record;
begin
  for p in select id, name, registration_number::text as reg, type::text as t
             from public.profiles where type::text in ('EXPERT', 'PEER')
  loop
    perform public.generate_provider_slots(p.id, p.name, p.reg, p.t);
  end loop;

  for p in select distinct s.expert_id as id from public.expert_schedule s
             join public.profiles pr on pr.id = s.expert_id
            where pr.type::text <> 'EXPERT'
  loop
    perform public.remove_provider_slots(p.id, 'EXPERT');
  end loop;

  for p in select distinct s.peer_id as id from public.student_schedule s
             join public.profiles pr on pr.id = s.peer_id
            where pr.type::text <> 'PEER'
  loop
    perform public.remove_provider_slots(p.id, 'PEER');
  end loop;
exception when undefined_table or undefined_column then
  raise notice 'role slot sync backfill skipped: %', sqlerrm;
end $$;

commit;
