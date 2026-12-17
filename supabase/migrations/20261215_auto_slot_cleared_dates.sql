-- Auto-slot cleared dates — Calm Space.
-- Expert/peer default slots are generated for the next 30 days by the
-- app. When the owner deletes every slot of a date, that date must
-- never refill — on any device. The app already remembers cleared
-- dates on-device; this table is the server copy. Client code is
-- fail-soft until this migration is applied.
-- Safe to apply any time; touches no existing table or data.

begin;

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
  for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists "auto_slot_cleared_insert_own" on public.auto_slot_cleared_dates;
create policy "auto_slot_cleared_insert_own" on public.auto_slot_cleared_dates
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "auto_slot_cleared_delete_own" on public.auto_slot_cleared_dates;
create policy "auto_slot_cleared_delete_own" on public.auto_slot_cleared_dates
  for delete to authenticated
  using (owner_id = auth.uid());

commit;
