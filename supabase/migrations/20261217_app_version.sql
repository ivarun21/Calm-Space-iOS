-- App update setting (Varun, 17 Dec 2026): Play Store par naya
-- version aane par app khud update banner dikhaye, aur bahut purana
-- version (min_supported se neeche) force update screen par ruk
-- jaye. Ek hi row wali chhoti table hai; admin panel se badlegi.
-- NOT applied live yet: Varun ki haan ke baad chalana hai. Jab tak
-- ye nahi chalti, app normal chalega, koi block nahi hoga.

begin;

-- Admin jaanch wala helper (ho to waisa hi, na ho to banao).
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and type::text = 'ADMIN'
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create table if not exists public.app_version (
  id boolean primary key default true check (id),
  latest_version_code integer not null check (latest_version_code > 0),
  min_supported_version_code integer not null
    check (min_supported_version_code > 0),
  update_message text check (
    update_message is null or char_length(update_message) <= 300
  ),
  updated_at timestamptz not null default now(),
  check (min_supported_version_code <= latest_version_code)
);

-- Shuruaat: abhi ka release 2.0.0 / versionCode 20 latest hai, aur
-- Play Store par chal raha 16 wala version bhi chalega, isliye
-- minimum 16 rakha hai. Abhi koi block nahi hoga. 2-3 update ke
-- baad admin panel se minimum badhana hai.
insert into public.app_version (
  id, latest_version_code, min_supported_version_code, update_message
) values (
  true, 20, 16,
  'Calm Space ka naya version aa gaya hai. Behtar experience ke liye update kar lo.'
)
on conflict (id) do nothing;

alter table public.app_version enable row level security;

-- Login se pehle bhi version check hona chahiye, isliye padhna sab
-- ke liye khula hai. Isme koi personal data nahi hai.
grant select on table public.app_version to anon, authenticated;
drop policy if exists "app_version_select_all" on public.app_version;
create policy "app_version_select_all"
  on public.app_version for select
  to anon, authenticated
  using (true);

-- Badalna sirf admin ka kaam hai.
grant insert, update on table public.app_version to authenticated;
drop policy if exists "app_version_insert_admin" on public.app_version;
create policy "app_version_insert_admin"
  on public.app_version for insert
  to authenticated
  with check (public.is_admin());
drop policy if exists "app_version_update_admin" on public.app_version;
create policy "app_version_update_admin"
  on public.app_version for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;
