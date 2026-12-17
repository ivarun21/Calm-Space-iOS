-- Admin authenticator reset (16 Dec 2026, Varun ke kehne par).
-- Admin kisi bhi user ka authenticator (MFA/TOTP) hata sakta hai,
-- taaki wo sirf password se login kar paaye aur dobara naya
-- authenticator code laga sake.
-- Sirf ADMIN caller chala sakta hai. Admin apna khud ka, aur ek
-- admin wale account ka authenticator isse nahi hata sakta.
-- Kitne factor hate, wo number wapas milta hai (0 = laga hi nahi tha).

begin;

create or replace function public.admin_remove_user_authenticator(
  target_user_id uuid
)
returns integer
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  caller_type text;
  target_type text;
  target_email text;
  removed integer;
begin
  if caller_id is null or target_user_id is null then
    raise exception 'Not allowed';
  end if;
  if target_user_id = caller_id then
    raise exception 'Admin cannot remove their own authenticator from here';
  end if;

  select type::text into caller_type
    from public.profiles where id = caller_id;
  if caller_type is distinct from 'ADMIN' then
    raise exception 'Only admin can remove an authenticator';
  end if;

  select type::text, lower(coalesce(email, ''))
    into target_type, target_email
    from public.profiles where id = target_user_id;
  if target_type is null then
    raise exception 'User not found';
  end if;
  if target_type = 'ADMIN'
     or target_email = 'calmspaces.admin@sgtuniversity.org' then
    raise exception 'The admin account authenticator cannot be removed';
  end if;

  delete from auth.mfa_factors where user_id = target_user_id;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.admin_remove_user_authenticator(uuid)
  from public, anon;
grant execute on function public.admin_remove_user_authenticator(uuid)
  to authenticated;

commit;
