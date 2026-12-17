-- Proposed extra lock (16 Dec 2026) — NOT applied live yet.
-- Existing only_one_admin trigger stops any other ADMIN and stops
-- this admin's email/role change. This adds:
--   1. admin profile row cannot be deleted
--   2. admin id / username / registration_number cannot change
-- Name, phone, bio and photo stay editable from app settings.
-- Note: Supabase dashboard owner can still change auth email/password
-- or drop this trigger, so the Supabase login stays only with Varun.

begin;

create or replace function public.only_one_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if lower(coalesce(old.email, ''))
       = 'calmspaces.admin@sgtuniversity.org' then
      raise exception 'The Calm Space admin account cannot be deleted';
    end if;
    return old;
  end if;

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
             <> 'calmspaces.admin@sgtuniversity.org'
          or new.id is distinct from old.id
          or new.username is distinct from old.username
          or new.registration_number
             is distinct from old.registration_number) then
    raise exception 'The Calm Space admin account cannot be changed';
  end if;

  return new;
end;
$$;
revoke all on function public.only_one_admin()
  from public, anon, authenticated;

drop trigger if exists only_one_admin on public.profiles;
create trigger only_one_admin
  before insert or update or delete on public.profiles
  for each row execute function public.only_one_admin();

commit;
