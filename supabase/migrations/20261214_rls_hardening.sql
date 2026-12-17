-- =====================================================================
-- Calm Space — RLS hardening migration (REVIEW BEFORE APPLYING)
-- =====================================================================
-- DO NOT apply blindly to production. Review this file and
-- apply it to the EXISTING Supabase project (SQL editor or supabase db
-- push) only after:
--   1. deploying the updated Edge Functions (book-session, send-push,
--      delete-user-auth) and
--   2. shipping an app build that uses get_login_email and no longer
--      reads profiles anonymously,
-- ideally rehearsed first on a staging copy with a restorable backup.
--
-- Basis: only tables/columns evidenced in app queries and existing
-- migrations. Idempotent: policies are dropped-if-exists and recreated;
-- helper functions use CREATE OR REPLACE. Wrapped in one transaction so
-- a failure leaves the database untouched.
--
-- Known residual (documented, not hidden): authenticated users can
-- still SELECT profile rows broadly because current screens query the
-- expert/peer directory, chat participants and community authors
-- directly. Column-level restriction needs a public-profile view and
-- query changes — a follow-up batch, deliberately not guessed here.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text = 'ADMIN'
  );
$$;

create or replace function public.my_profile_type()
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select type::text from public.profiles where id = auth.uid();
$$;

create or replace function public.my_registration_number()
returns numeric
language sql stable security definer set search_path = public, pg_temp
as $$
  select registration_number from public.profiles where id = auth.uid();
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_profile_type() from public, anon;
revoke all on function public.my_registration_number() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_profile_type() to authenticated;
grant execute on function public.my_registration_number() to authenticated;

-- Login-by-registration-number without anonymous profiles reads.
-- Returns only the single email for an exact registration number.
create or replace function public.get_login_email(reg_to_check numeric)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select email from public.profiles
  where registration_number = reg_to_check
  limit 1;
$$;
revoke all on function public.get_login_email(numeric) from public;
grant execute on function public.get_login_email(numeric) to anon, authenticated;

-- Registration uniqueness checks run pre-auth; keep them callable.
grant execute on function public.check_username_exists(text) to anon, authenticated;
grant execute on function public.check_registration_exists(numeric) to anon, authenticated;

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
revoke all on table public.profiles from anon;
grant select, update, delete on table public.profiles to authenticated;

drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_delete_own_or_admin" on public.profiles;
create policy "profiles_delete_own_or_admin" on public.profiles
  for delete to authenticated
  using (id = auth.uid() or public.is_admin());
-- No INSERT policy: rows are created by the signup trigger only.

-- Privilege-escalation guard: a non-admin must never change their own
-- role, registration number, email or id through the update policy.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.type is distinct from old.type
       or new.registration_number is distinct from old.registration_number
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'PROFILE_FIELD_NOT_EDITABLE';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_privilege_guard on public.profiles;
create trigger profiles_privilege_guard
  before update on public.profiles
  for each row execute function public.prevent_profile_privilege_escalation();

-- ---------------------------------------------------------------------
-- mood_entries (owner only; re-asserts the 20260815 policy)
-- ---------------------------------------------------------------------
alter table public.mood_entries enable row level security;
revoke all on table public.mood_entries from anon;
grant select, insert, update, delete on table public.mood_entries to authenticated;
drop policy if exists "Users can manage own mood entries" on public.mood_entries;
create policy "Users can manage own mood entries" on public.mood_entries
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- messages (participants only)
-- ---------------------------------------------------------------------
alter table public.messages enable row level security;
revoke all on table public.messages from anon;
grant select, insert, update, delete on table public.messages to authenticated;

drop policy if exists "messages_select_participant" on public.messages;
create policy "messages_select_participant" on public.messages
  for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid());

-- Read receipts: only the receiver may update (e.g. is_read).
drop policy if exists "messages_update_receiver" on public.messages;
create policy "messages_update_receiver" on public.messages
  for update to authenticated
  using (receiver_id = auth.uid())
  with check (receiver_id = auth.uid());

-- Current UI lets either participant clear a conversation.
drop policy if exists "messages_delete_participant" on public.messages;
create policy "messages_delete_participant" on public.messages
  for delete to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

-- ---------------------------------------------------------------------
-- community_post / post_comment (read: any signed-in user;
-- write: author or admin). Legacy rows are keyed by registration
-- number in user_id (text) with profile_id null.
-- ---------------------------------------------------------------------
alter table public.community_post enable row level security;
revoke all on table public.community_post from anon;
grant select, insert, update, delete on table public.community_post to authenticated;

drop policy if exists "community_post_select_authenticated" on public.community_post;
create policy "community_post_select_authenticated" on public.community_post
  for select to authenticated using (true);

drop policy if exists "community_post_insert_author" on public.community_post;
create policy "community_post_insert_author" on public.community_post
  for insert to authenticated
  with check (profile_id = auth.uid());

drop policy if exists "community_post_update_author_or_admin" on public.community_post;
create policy "community_post_update_author_or_admin" on public.community_post
  for update to authenticated
  using (profile_id = auth.uid() or public.is_admin())
  with check (profile_id = auth.uid() or public.is_admin());

drop policy if exists "community_post_delete_author_or_admin" on public.community_post;
create policy "community_post_delete_author_or_admin" on public.community_post
  for delete to authenticated
  using (
    profile_id = auth.uid()
    or public.is_admin()
    or (profile_id is null
        and user_id = public.my_registration_number()::text)
  );

alter table public.post_comment enable row level security;
revoke all on table public.post_comment from anon;
grant select, insert, update, delete on table public.post_comment to authenticated;

drop policy if exists "post_comment_select_authenticated" on public.post_comment;
create policy "post_comment_select_authenticated" on public.post_comment
  for select to authenticated using (true);

drop policy if exists "post_comment_insert_author" on public.post_comment;
create policy "post_comment_insert_author" on public.post_comment
  for insert to authenticated
  with check (profile_id = auth.uid());

drop policy if exists "post_comment_delete_author_or_admin" on public.post_comment;
create policy "post_comment_delete_author_or_admin" on public.post_comment
  for delete to authenticated
  using (
    profile_id = auth.uid()
    or public.is_admin()
    or (profile_id is null
        and user_id = public.my_registration_number()::text)
  );

-- community_feed / community_comments are read-only in the app and are
-- believed to be views (no definition in repo migrations). If they are
-- views, make them respect the caller's RLS instead of the view owner's.
do $$
declare
  v_name text;
begin
  foreach v_name in array array['community_feed', 'community_comments']
  loop
    if exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = v_name and c.relkind = 'v'
    ) then
      execute format(
        'alter view public.%I set (security_invoker = true)', v_name);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- book_request (student or provider; inserts only via the
-- service-role booking RPC, so no client INSERT policy)
-- ---------------------------------------------------------------------
alter table public.book_request enable row level security;
revoke all on table public.book_request from anon;
grant select, update, delete on table public.book_request to authenticated;

drop policy if exists "book_request_select_party" on public.book_request;
create policy "book_request_select_party" on public.book_request
  for select to authenticated
  using (
    student_id = auth.uid()
    or expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  );

-- Providers approve/reject/complete; students must not self-approve.
drop policy if exists "book_request_update_provider" on public.book_request;
create policy "book_request_update_provider" on public.book_request
  for update to authenticated
  using (
    expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  )
  with check (
    expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  );

drop policy if exists "book_request_delete_party" on public.book_request;
create policy "book_request_delete_party" on public.book_request
  for delete to authenticated
  using (
    student_id = auth.uid()
    or expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  );

-- ---------------------------------------------------------------------
-- expert_schedule / student_schedule
-- Slots are browsable by any signed-in student; only the owning
-- provider (by uid or registration number) may write.
-- ---------------------------------------------------------------------
alter table public.expert_schedule enable row level security;
revoke all on table public.expert_schedule from anon;
grant select, insert, update, delete on table public.expert_schedule to authenticated;

drop policy if exists "expert_schedule_select_authenticated" on public.expert_schedule;
create policy "expert_schedule_select_authenticated" on public.expert_schedule
  for select to authenticated using (true);

drop policy if exists "expert_schedule_write_owner" on public.expert_schedule;
create policy "expert_schedule_write_owner" on public.expert_schedule
  for all to authenticated
  using (
    expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  )
  with check (
    expert_id = auth.uid()
    or expert_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  );

alter table public.student_schedule enable row level security;
revoke all on table public.student_schedule from anon;
grant select, insert, update, delete on table public.student_schedule to authenticated;

drop policy if exists "student_schedule_select_authenticated" on public.student_schedule;
create policy "student_schedule_select_authenticated" on public.student_schedule
  for select to authenticated using (true);

drop policy if exists "student_schedule_write_owner" on public.student_schedule;
create policy "student_schedule_write_owner" on public.student_schedule
  for all to authenticated
  using (
    peer_id = auth.uid()
    or peer_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  )
  with check (
    peer_id = auth.uid()
    or peer_registration_number::text = public.my_registration_number()::text
    or public.is_admin()
  );

-- ---------------------------------------------------------------------
-- student_locations (SOS): insert own (registration number must match
-- the caller's profile); only admins may read or resolve.
-- ---------------------------------------------------------------------
alter table public.student_locations enable row level security;
revoke all on table public.student_locations from anon;
grant select, insert, update, delete on table public.student_locations to authenticated;

drop policy if exists "student_locations_insert_own" on public.student_locations;
create policy "student_locations_insert_own" on public.student_locations
  for insert to authenticated
  with check (student_reg::text = public.my_registration_number()::text);

drop policy if exists "student_locations_select_admin" on public.student_locations;
create policy "student_locations_select_admin" on public.student_locations
  for select to authenticated
  using (public.is_admin() or student_reg::text = public.my_registration_number()::text);

drop policy if exists "student_locations_update_admin" on public.student_locations;
create policy "student_locations_update_admin" on public.student_locations
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "student_locations_delete_own_or_admin" on public.student_locations;
create policy "student_locations_delete_own_or_admin" on public.student_locations
  for delete to authenticated
  using (public.is_admin() or student_reg::text = public.my_registration_number()::text);

-- ---------------------------------------------------------------------
-- push_tokens (owner only; send-push reads via service role)
-- ---------------------------------------------------------------------
alter table public.push_tokens enable row level security;
revoke all on table public.push_tokens from anon;
grant select, insert, update, delete on table public.push_tokens to authenticated;

drop policy if exists "push_tokens_manage_own" on public.push_tokens;
create policy "push_tokens_manage_own" on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- notifications (announcements): authors manage their own; recipients
-- read by audience type. Only EXPERT/ADMIN profiles may publish.
-- ---------------------------------------------------------------------
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon;
grant select, insert, update, delete on table public.notifications to authenticated;

drop policy if exists "notifications_select_audience" on public.notifications;
create policy "notifications_select_audience" on public.notifications
  for select to authenticated
  using (
    sender_id = auth.uid()
    or public.is_admin()
    or receiver_type::text = 'ALL'
    or receiver_type::text = public.my_profile_type() || 'S'
  );

drop policy if exists "notifications_insert_author" on public.notifications;
create policy "notifications_insert_author" on public.notifications
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and sender_type::text = public.my_profile_type()
    and public.my_profile_type() in ('EXPERT', 'ADMIN')
  );

drop policy if exists "notifications_delete_author" on public.notifications;
create policy "notifications_delete_author" on public.notifications
  for delete to authenticated
  using (sender_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------
-- help: anyone may submit a request; only admins may read them.
-- (Client no longer uses INSERT ... RETURNING.)
-- ---------------------------------------------------------------------
alter table public.help enable row level security;
revoke all on table public.help from anon, authenticated;
grant insert on table public.help to anon, authenticated;
grant select, delete on table public.help to authenticated;

drop policy if exists "help_insert_anyone" on public.help;
create policy "help_insert_anyone" on public.help
  for insert to anon, authenticated
  with check (char_length(message) between 1 and 2000);

drop policy if exists "help_select_admin" on public.help;
create policy "help_select_admin" on public.help
  for select to authenticated
  using (public.is_admin());

drop policy if exists "help_delete_admin" on public.help;
create policy "help_delete_admin" on public.help
  for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- Storage: media bucket.
-- Public read is intentional (app uses getPublicUrl for community
-- media). Writes are restricted to the caller's own folder:
-- community/<auth-uid>/<file>. Legacy unscoped objects stay readable
-- but can no longer be created or deleted by regular users; admins
-- may clean them up.
-- ---------------------------------------------------------------------
drop policy if exists "media_public_read" on storage.objects;
create policy "media_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'media');

drop policy if exists "media_insert_own_folder" on storage.objects;
create policy "media_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = 'community'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "media_update_own_folder" on storage.objects;
create policy "media_update_own_folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = 'community'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = 'community'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists "media_delete_own_folder_or_admin" on storage.objects;
create policy "media_delete_own_folder_or_admin" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and (
      ((storage.foldername(name))[1] = 'community'
       and (storage.foldername(name))[2] = auth.uid()::text)
      or public.is_admin()
    )
  );

-- library_pdfs: read-only library resources, no user uploads.
drop policy if exists "library_pdfs_public_read" on storage.objects;
create policy "library_pdfs_public_read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'library_pdfs');

commit;
