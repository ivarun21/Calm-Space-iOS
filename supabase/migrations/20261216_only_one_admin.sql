-- Only one admin (16 Dec 2026, Varun ke kehne par live lagaya).
-- Sirf calmspaces.admin@sgtuniversity.org ADMIN reh sakta hai.
-- Database se bhi koi aur ADMIN karne ki koshish rukegi, aur
-- is admin ka role/email bhi badla nahi ja sakta.
-- Note: database malik trigger hata sakta hai, isliye Supabase
-- login sirf Varun ke paas rahe.

begin;

update public.profiles
   set type = 'STUDENT'
 where type::text = 'ADMIN'
   and lower(email) <> 'calmspaces.admin@sgtuniversity.org';

create or replace function public.only_one_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.type::text = 'ADMIN'
     and lower(coalesce(new.email, ''))
         <> 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'Only the Calm Space admin account can be ADMIN';
  end if;
  if tg_op = 'UPDATE'
     and lower(coalesce(old.email, ''))
         = 'calmspaces.admin@sgtuniversity.org'
     and (new.type::text <> 'ADMIN'
          or lower(coalesce(new.email, ''))
             <> 'calmspaces.admin@sgtuniversity.org') then
    raise exception 'The Calm Space admin account cannot be changed';
  end if;
  return new;
end;
$$;
revoke all on function public.only_one_admin()
  from public, anon, authenticated;

drop trigger if exists only_one_admin on public.profiles;
create trigger only_one_admin
  before insert or update on public.profiles
  for each row execute function public.only_one_admin();

commit;
