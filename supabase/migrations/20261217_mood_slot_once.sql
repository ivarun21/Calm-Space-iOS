-- Mood slot ek hi baar (17 Dec 2026, Varun): ek time slot mein ek hi
-- mood entry bane, aur save/skip/delete ke baad wahi slot dobara na
-- poochha jaye — logout/login aur dusre phone par bhi.
-- 1. Ek slot ki purani duplicate entries saaf hongi (sabse nayi bachegi).
-- 2. Uske baad database ek slot mein dusri entry banne hi nahi dega.
-- 3. mood_prompt_state table: kaunsa slot ho gaya/skip/delete hua, ye
--    server par yaad rahega; purani entries se done mark bhar jayega.
-- NOT applied live yet: Varun ki haan ke baad chalana hai.

begin;

-- 1. Dedupe: same user + date + slot ki sabse nayi entry rakho.
delete from public.mood_entries m
using public.mood_entries newer
where m.user_id = newer.user_id
  and m.entry_date = newer.entry_date
  and m.schedule_key = newer.schedule_key
  and m.schedule_key is not null
  and m.schedule_key <> ''
  and (
    newer.created_at > m.created_at
    or (newer.created_at = m.created_at and newer.id::text > m.id::text)
  );

-- 2. Ek slot, ek entry — database taraf pakki rok.
create unique index if not exists mood_entries_one_per_slot
  on public.mood_entries (user_id, entry_date, schedule_key)
  where schedule_key is not null and schedule_key <> '';

-- 3. Slot handled marks (done / skipped / deleted), server par.
create table if not exists public.mood_prompt_state (
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  schedule_key text not null
    check (schedule_key in ('slot_1','slot_2','slot_3','slot_4','slot_5','slot_6')),
  status text not null check (status in ('done', 'skipped', 'deleted')),
  updated_at timestamptz not null default now(),
  primary key (user_id, entry_date, schedule_key)
);

alter table public.mood_prompt_state enable row level security;

drop policy if exists "Users manage own mood prompt state" on public.mood_prompt_state;
create policy "Users manage own mood prompt state"
  on public.mood_prompt_state
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.mood_prompt_state to authenticated;

-- Purani entries wale slot pehle se done mark ho jayein, taaki migration
-- ke turant baad kisi ko wahi slot dobara na poochha jaye.
insert into public.mood_prompt_state (user_id, entry_date, schedule_key, status)
select distinct user_id, entry_date::date, schedule_key, 'done'
from public.mood_entries
where schedule_key in ('slot_1','slot_2','slot_3','slot_4','slot_5','slot_6')
on conflict (user_id, entry_date, schedule_key) do nothing;

commit;
