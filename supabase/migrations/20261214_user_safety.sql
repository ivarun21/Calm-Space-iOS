-- =====================================================================
-- Calm Space — report/block tables (REVIEW BEFORE APPLYING)
-- =====================================================================
-- Varun: review, then apply to the EXISTING Supabase project after
-- 20261214_rls_hardening.sql (uses its public.is_admin() helper).
-- The app already fails safe before this is applied: blocks are kept
-- on-device and reports fall back to the admin-read help table.
-- Idempotent; wrapped in one transaction.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- user_blocks: who blocked whom. A user only ever sees own blocks.
-- ---------------------------------------------------------------------
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);

alter table public.user_blocks enable row level security;
revoke all on table public.user_blocks from anon, authenticated;
grant select, insert, delete on table public.user_blocks to authenticated;

drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own" on public.user_blocks
  for select to authenticated using (blocker_id = auth.uid());

drop policy if exists "user_blocks_insert_own" on public.user_blocks;
create policy "user_blocks_insert_own" on public.user_blocks
  for insert to authenticated with check (blocker_id = auth.uid());

drop policy if exists "user_blocks_delete_own" on public.user_blocks;
create policy "user_blocks_delete_own" on public.user_blocks
  for delete to authenticated using (blocker_id = auth.uid());

-- ---------------------------------------------------------------------
-- content_reports: UGC reports for admin review. Reporter identity is
-- visible to admins only; reporters can read back only their own.
-- ---------------------------------------------------------------------
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'message', 'user')),
  target_id text not null check (char_length(target_id) between 1 and 100),
  reason text not null check (char_length(reason) between 1 and 100),
  status text not null default 'pending'
    check (status in ('pending', 'reviewed', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  -- One open report per reporter per target; re-report after review
  -- requires the admin to close the previous one first.
  unique (reporter_id, target_type, target_id)
);

create index if not exists content_reports_status_created_idx
  on public.content_reports (status, created_at desc);

alter table public.content_reports enable row level security;
revoke all on table public.content_reports from anon, authenticated;
grant select, insert, update on table public.content_reports to authenticated;

drop policy if exists "content_reports_insert_own" on public.content_reports;
create policy "content_reports_insert_own" on public.content_reports
  for insert to authenticated
  with check (reporter_id = auth.uid() and reported_user_id is distinct from auth.uid());

drop policy if exists "content_reports_select_own_or_admin" on public.content_reports;
create policy "content_reports_select_own_or_admin" on public.content_reports
  for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

-- Only admins move a report through review; reporters cannot edit.
drop policy if exists "content_reports_update_admin" on public.content_reports;
create policy "content_reports_update_admin" on public.content_reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
