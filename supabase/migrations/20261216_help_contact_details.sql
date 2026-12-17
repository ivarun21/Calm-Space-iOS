-- Help contact details — Calm Space (Varun, 16 Dec 2026).
-- Help form ab naam + email (mandatory) aur registration number
-- (optional) leta hai, taaki admin ko pata chale kisne help maangi.
--   * help.sender_email / sender_registration_number column jode.
--   * bind_help_sender trigger update: signed-in user ka naam,
--     email aur registration uski apni profile se aayega (client
--     jo bheje wo nahi chalega); bina login wala form ka naam,
--     email, registration rakhega lekin sender_id/sender_type
--     null rahega taaki koi kisi aur ke naam par help na bhej sake.
--   * Naam/email ki lambai par check, taaki modified client
--     oversized row na daal sake.
-- Signup par registration number optional hai: profiles ka
-- registration_number pehle se nullable hai (7 purane account
-- bina registration ke live hain), isliye wahan koi badlav nahi.
-- NOT applied live yet: Varun ki haan ke baad chalana hai. App
-- bina iske bhi chalta hai (naam/email message ke upar likh kar
-- bhej deta hai).

begin;

alter table public.help add column if not exists sender_email text;
alter table public.help add column if not exists sender_registration_number numeric;

create or replace function public.bind_help_sender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_type text;
  v_email text;
  v_reg numeric;
begin
  if v_uid is null then
    -- Pre-login help: form wala naam/email/registration rahega,
    -- lekin pehchan (id/type) kabhi client se nahi aayegi.
    new.sender_id := null;
    new.sender_type := null;
    new.sender_name := nullif(btrim(left(coalesce(new.sender_name, ''), 100)), '');
    new.sender_email := nullif(lower(btrim(left(coalesce(new.sender_email, ''), 254))), '');
    if new.sender_registration_number is not null
       and (new.sender_registration_number <= 0
            or new.sender_registration_number >= 1000000000000000) then
      new.sender_registration_number := null;
    end if;
    return new;
  end if;

  select p.name, p.type::text, p.email, p.registration_number
    into v_name, v_type, v_email, v_reg
    from public.profiles p
   where p.id = v_uid;

  new.sender_id := v_uid;
  new.sender_name := coalesce(v_name, nullif(btrim(left(coalesce(new.sender_name, ''), 100)), ''));
  new.sender_type := v_type;
  new.sender_email := coalesce(
    v_email,
    nullif(lower(btrim(left(coalesce(new.sender_email, ''), 254))), ''));
  new.sender_registration_number := coalesce(v_reg, new.sender_registration_number);
  return new;
end;
$$;

revoke all on function public.bind_help_sender() from public, anon, authenticated;

drop trigger if exists bind_help_sender on public.help;
create trigger bind_help_sender
  before insert on public.help
  for each row execute function public.bind_help_sender();

commit;
