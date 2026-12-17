-- Admin booking overview — Calm Space.
-- Admin ko saari booking dekhni aur zaroorat par cancel karni hai
-- (overview dashboard). Participant policy waisi hi rehti hai;
-- ye sirf admin ke liye alag select/update policy jodti hai.
-- Standalone + idempotent; koi data row nahi chhuta.

begin;

alter table public.book_request enable row level security;
grant select, update on table public.book_request to authenticated;

drop policy if exists "book_request_select_admin" on public.book_request;
create policy "book_request_select_admin" on public.book_request
  for select to authenticated
  using (public.is_admin());

drop policy if exists "book_request_update_admin" on public.book_request;
create policy "book_request_update_admin" on public.book_request
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
