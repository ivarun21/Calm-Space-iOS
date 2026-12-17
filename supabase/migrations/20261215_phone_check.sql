-- Phone duplicate check for registration.
-- Same pattern as check_username_exists: boolean only, no profile data.
create or replace function public.check_phone_exists(phone_to_check numeric)
returns boolean as $$
begin
  return exists (
    select 1 from public.profiles
    where phone_number = phone_to_check
  );
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function public.check_phone_exists(numeric) from public;
grant execute on function public.check_phone_exists(numeric) to anon, authenticated;
