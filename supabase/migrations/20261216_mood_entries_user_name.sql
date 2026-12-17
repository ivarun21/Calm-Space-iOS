-- Mood entries user name — Calm Space.
-- Varun: mood_entries table mein user ka naam bhi dikhna chahiye.
-- user_name column jodta hai, purani entry mein profiles se naam
-- bhar deta hai, aur trigger har nayi entry par naam khud bhar
-- deta hai (client ko naam bhejna zaroori nahi, galat naam bhi
-- nahi ja sakta). Standalone + idempotent; koi entry delete nahi hoti.

begin;

alter table public.mood_entries
  add column if not exists user_name text;

-- Purani entry: profile se naam bharo.
update public.mood_entries m
   set user_name = p.name
  from public.profiles p
 where p.id = m.user_id
   and (m.user_name is null or btrim(m.user_name) = '');

-- Nayi/badli entry par naam hamesha profile se aaye.
create or replace function public.fill_mood_entry_user_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select name into new.user_name
    from public.profiles
   where id = new.user_id;
  return new;
exception when others then
  return new; -- naam na mile to bhi mood save na ruke
end;
$$;

revoke all on function public.fill_mood_entry_user_name()
  from public, anon, authenticated;

drop trigger if exists fill_mood_entry_user_name on public.mood_entries;
create trigger fill_mood_entry_user_name
  before insert or update of user_id on public.mood_entries
  for each row execute function public.fill_mood_entry_user_name();

commit;
