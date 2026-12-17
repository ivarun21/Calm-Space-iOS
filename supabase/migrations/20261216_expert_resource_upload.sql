-- Expert resource upload (16 Dec 2026) — NOT applied live yet.
-- Expert/admin library_pdfs bucket mein file aur library table mein
-- row daal sake; student sirf padh sake. Bucket public-read pehle se
-- hai, isliye student ko uploaded resource turant dikhega.

begin;

alter table public.library enable row level security;

drop policy if exists library_select_authenticated on public.library;
create policy library_select_authenticated
  on public.library for select to authenticated
  using (true);

drop policy if exists library_insert_expert_admin on public.library;
create policy library_insert_expert_admin
  on public.library for insert to authenticated
  with check (exists (
    select 1 from public.profiles p
    where p.id::text = (select auth.uid())::text
      and p.type::text in ('EXPERT', 'ADMIN')
  ));

drop policy if exists library_pdfs_insert_expert_admin on storage.objects;
create policy library_pdfs_insert_expert_admin
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'library_pdfs'
    and exists (
      select 1 from public.profiles p
      where p.id::text = (select auth.uid())::text
        and p.type::text in ('EXPERT', 'ADMIN')
    )
  );

commit;
