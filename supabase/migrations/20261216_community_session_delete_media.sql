-- Community media + session delete — Calm Space (16 Dec 2026).
-- NOT applied live yet. Varun ke kehne par hi chalana.
--
-- Kya karta hai (numbered asar):
--   1. book_request_archive table: delete ki gayi booking ki ek copy
--      sirf admin padh sakta hai (student/expert/peer nahi). Isse
--      student ki history/recent aur book_request se row poori tarah
--      hat ti hai, lekin admin ke paas record rehta hai.
--   2. delete_my_booking(uuid) RPC: sirf apni booking (student ya
--      provider) ya admin delete kar sakta hai; dusre ki booking
--      delete nahi hogi. Row pehle archive mein jaati hai, phir
--      book_request se delete hoti hai. Slot app khaali karta hai
--      (booked_by guard ke saath), jaise pehle hota tha.
--   3. book_request par direct DELETE policy + grant pakka: apni row
--      (student/provider) ya admin. App ka fallback rasta bhi chalega
--      agar RPC kabhi na mile.
--   4. media storage bucket pakka: public read (app public URL use
--      karta hai), file size limit kam se kam 50 MB (video limit),
--      aur insert/update/delete sirf apne community/<uid>/ folder mein
--      — student, peer, expert, admin sab ke liye ek hi rule.
--      MIME type ki pabandi bucket par nahi lagayi (web app bhi yehi
--      database/bucket share karta hai); app khud photo/video type
--      aur size check karta hai.
-- Koi purani booking/post/media row delete ya badli nahi jaati.
-- Idempotent hai; dobara chalane par nuksan nahi.

begin;

-- ---------------------------------------------------------------------
-- 1. Admin-only archive of deleted bookings
-- ---------------------------------------------------------------------
create table if not exists public.book_request_archive (
  id uuid primary key default gen_random_uuid(),
  booking_id text,
  student_id uuid,
  expert_id uuid,
  deleted_by uuid,
  deleted_at timestamptz not null default now(),
  booking jsonb not null
);

alter table public.book_request_archive enable row level security;
revoke all on table public.book_request_archive from anon;
grant select on table public.book_request_archive to authenticated;

drop policy if exists "book_request_archive_select_admin"
  on public.book_request_archive;
create policy "book_request_archive_select_admin"
  on public.book_request_archive
  for select to authenticated
  using (public.is_admin());
-- No insert/update/delete policy: only the security-definer RPC below
-- writes here, and nobody rewrites the archive through the API.

-- ---------------------------------------------------------------------
-- 2. Delete-my-booking RPC (archive first, then hard delete)
-- ---------------------------------------------------------------------
create or replace function public.delete_my_booking(p_booking_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.book_request%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  select * into v_row
  from public.book_request
  where id::text = p_booking_id::text
  for update;

  if not found then
    return 'not_found';
  end if;

  -- Sirf booking ke student/provider, ya admin. Dusre ki booking
  -- is raste se kabhi delete nahi hogi.
  if v_row.student_id::text is distinct from v_uid::text
     and v_row.expert_id::text is distinct from v_uid::text
     and not public.is_admin() then
    raise exception 'not your booking' using errcode = '42501';
  end if;

  insert into public.book_request_archive
    (booking_id, student_id, expert_id, deleted_by, booking)
  values (
    v_row.id::text,
    case when v_row.student_id::text ~
      '^[0-9a-fA-F-]{36}$' then v_row.student_id::text::uuid end,
    case when v_row.expert_id::text ~
      '^[0-9a-fA-F-]{36}$' then v_row.expert_id::text::uuid end,
    v_uid,
    to_jsonb(v_row)
  );

  delete from public.book_request where id::text = p_booking_id::text;
  return 'deleted';
end;
$$;

revoke all on function public.delete_my_booking(uuid) from public, anon;
grant execute on function public.delete_my_booking(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Direct delete policy (app fallback + expert delete button)
-- ---------------------------------------------------------------------
alter table public.book_request enable row level security;
grant select, update, delete on table public.book_request to authenticated;

drop policy if exists "book_request_delete_own_or_admin"
  on public.book_request;
create policy "book_request_delete_own_or_admin"
  on public.book_request
  for delete to authenticated
  using (
    student_id::text = (select auth.uid())::text
    or expert_id::text = (select auth.uid())::text
    or public.is_admin()
  );

-- ---------------------------------------------------------------------
-- 4. Community media bucket: photo/video for every role
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)
on conflict (id) do update
  set public = true,
      file_size_limit = greatest(
        coalesce(storage.buckets.file_size_limit, 0), 52428800);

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
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists "media_update_own_folder" on storage.objects;
create policy "media_update_own_folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = 'community'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'media'
    and (storage.foldername(name))[1] = 'community'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

drop policy if exists "media_delete_own_folder_or_admin" on storage.objects;
create policy "media_delete_own_folder_or_admin" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and (
      ((storage.foldername(name))[1] = 'community'
       and (storage.foldername(name))[2] = (select auth.uid())::text)
      or public.is_admin()
    )
  );

commit;
