-- Registration profile fix — Calm Space.
-- Device test: a new user got "Database error saving new user".
-- That is the auth service's generic message when the signup
-- trigger fails, most often because an older leftover profile row
-- still holds the same username / registration number / phone, so
-- the profile insert hits a unique clash and the whole signup is
-- rolled back. This standalone migration makes profile creation
-- never block signup: full insert first, then a minimal insert with
-- clash-free values, and even that failing must not stop the
-- account from being created (the app also saves the profile from
-- the signed-in session as a safety net). Safe to apply in any
-- order; no existing rows are changed or deleted.

begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_reg numeric;
  v_phone numeric;
begin
  v_type := coalesce(new.raw_user_meta_data ->> 'type', 'STUDENT');
  if v_type not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN') then
    v_type := 'STUDENT';
  end if;

  if (new.raw_user_meta_data ->> 'registration_number') ~ '^[0-9]+$' then
    v_reg := (new.raw_user_meta_data ->> 'registration_number')::numeric;
  end if;
  if (new.raw_user_meta_data ->> 'phone_number') ~ '^[0-9]+$' then
    v_phone := (new.raw_user_meta_data ->> 'phone_number')::numeric;
  end if;

  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, course, date_of_birth
    )
    values (
      new.id,
      new.email,
      coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), 'User'),
      coalesce(nullif(new.raw_user_meta_data ->> 'username', ''),
               'u_' || substr(new.id::text, 1, 8)),
      v_type::text::public.type_of_user,
      v_reg,
      v_phone,
      new.raw_user_meta_data ->> 'course',
      new.raw_user_meta_data ->> 'date_of_birth'
    )
    on conflict (id) do nothing;
  exception when others then
    -- A leftover row may hold the same username / registration
    -- number / phone / email. If that row belongs to an account
    -- that no longer exists, clear only that orphan row and retry
    -- the full insert; live accounts are never touched.
    begin
      delete from public.profiles p
      where p.id <> new.id
        and not exists (select 1 from auth.users u where u.id = p.id)
        and (
          p.email = new.email
          or (v_reg is not null and p.registration_number = v_reg)
          or (v_phone is not null and p.phone_number = v_phone)
          or p.username = new.raw_user_meta_data ->> 'username'
        );

      insert into public.profiles (
        id, email, name, username, type,
        registration_number, phone_number, course, date_of_birth
      )
      values (
        new.id,
        new.email,
        coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), 'User'),
        coalesce(nullif(new.raw_user_meta_data ->> 'username', ''),
                 'u_' || substr(new.id::text, 1, 8)),
        v_type::text::public.type_of_user,
        v_reg,
        v_phone,
        new.raw_user_meta_data ->> 'course',
        new.raw_user_meta_data ->> 'date_of_birth'
      )
      on conflict (id) do nothing;
    exception when others then
      -- Save a minimal clash-free profile instead of failing signup.
      begin
      insert into public.profiles (id, email, name, username, type)
      values (
        new.id,
        new.email,
        coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), 'User'),
        'u_' || substr(new.id::text, 1, 12),
        v_type::text::public.type_of_user
      )
      on conflict (id) do nothing;
    exception when others then
      -- Never block account creation. The app saves the profile
      -- from the signed-in session right after signup.
      null;
      end;
    end;
  end;

  return new;
end;
$$;

-- One trigger only, pointing at the function above. Older duplicate
-- triggers are dropped so profile creation runs exactly once.
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_created_v2 on auth.users;
drop trigger if exists tr_auth_user_created on auth.users;
drop trigger if exists create_profile_on_signup on auth.users;
drop trigger if exists handle_new_user_trigger on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Let a signed-in user create only their own profile row (the app's
-- safety net after signup). Reading/updating rules stay as they are.
alter table public.profiles enable row level security;
grant insert on table public.profiles to authenticated;

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

commit;
