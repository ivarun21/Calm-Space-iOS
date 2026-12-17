-- Registration fields + bio — Calm Space.
-- Device test: new account got a random username and name, and
-- date of birth / phone / registration number never reached the
-- database. Cause: the form sent DOB as DD/MM/YYYY; storing that
-- fails (or swaps day/month), the full profile insert rolled back,
-- and only a minimal random-username profile was saved. This
-- migration: parses DOB in either format, keeps every field in
-- each fallback step (only the clashing field is dropped), repairs
-- existing half-saved profiles from signup metadata, and adds bio.
-- Standalone + idempotent; live accounts are never deleted.

begin;

alter table public.profiles add column if not exists bio text;

do $$
begin
  alter table public.profiles
    add constraint profiles_bio_length check (bio is null or char_length(bio) <= 300);
exception when duplicate_object then null;
end $$;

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
  v_dob text;
  v_name text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), 'User');
  v_username text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
                              'u_' || substr(new.id::text, 1, 8));
  v_course text := nullif(btrim(new.raw_user_meta_data ->> 'course'), '');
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

  -- DOB arrives as YYYY-MM-DD now, DD/MM/YYYY from older builds.
  begin
    if (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{2}/\d{2}/\d{4}$' then
      v_dob := to_char(to_date(new.raw_user_meta_data ->> 'date_of_birth', 'DD/MM/YYYY'),
                       'YYYY-MM-DD');
    elsif (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{4}-\d{2}-\d{2}$' then
      v_dob := (new.raw_user_meta_data ->> 'date_of_birth')::date::text;
    end if;
  exception when others then
    v_dob := null;
  end;

  -- Clear only orphan rows (account gone) holding the same details.
  begin
    delete from public.profiles p
    where p.id <> new.id
      and not exists (select 1 from auth.users u where u.id = p.id)
      and (p.email = new.email
           or (v_reg is not null and p.registration_number = v_reg)
           or (v_phone is not null and p.phone_number = v_phone)
           or p.username = v_username);
  exception when others then null;
  end;

  -- 1. Full profile. On conflict, fill the row another trigger may
  --    have saved minimally, instead of leaving random values.
  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, course, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user,
            v_reg, v_phone, v_course, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      course = coalesce(excluded.course, public.profiles.course),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

  -- 2. Same, without course (in case the stored value is rejected).
  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

  -- 3. Keep name/username/reg/phone even if DOB is rejected.
  begin
    insert into public.profiles (
      id, email, name, username, type, registration_number, phone_number)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number);
    return new;
  exception when others then null;
  end;

  -- 4. Last resort: real name always, random username only on clash.
  begin
    insert into public.profiles (id, email, name, username, type)
    values (new.id, new.email, v_name,
            'u_' || substr(new.id::text, 1, 12),
            v_type::text::public.type_of_user)
    on conflict (id) do update set name = excluded.name;
  exception when others then null;
  end;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- One signup trigger only: drop older duplicate profile triggers.
do $$
declare trg record;
begin
  for trg in
    select t.tgname
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = 'auth.users'::regclass
       and not t.tgisinternal
       and p.proname in ('handle_new_auth_user', 'handle_new_user_v3',
                         'sync_profiles_user_type')
  loop
    execute format('drop trigger if exists %I on auth.users', trg.tgname);
  end loop;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_created_v2 on auth.users;
drop trigger if exists tr_auth_user_created on auth.users;
drop trigger if exists create_profile_on_signup on auth.users;
drop trigger if exists handle_new_user_trigger on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Repair half-saved profiles from their signup metadata: fill only
-- missing/random values, never overwrite real saved details.
do $$
declare r record;
begin
  for r in
    select p.id,
           nullif(btrim(u.raw_user_meta_data ->> 'name'), '') as meta_name,
           nullif(btrim(u.raw_user_meta_data ->> 'username'), '') as meta_username,
           case when (u.raw_user_meta_data ->> 'registration_number') ~ '^[0-9]+$'
                then (u.raw_user_meta_data ->> 'registration_number')::numeric end as meta_reg,
           case when (u.raw_user_meta_data ->> 'phone_number') ~ '^[0-9]+$'
                then (u.raw_user_meta_data ->> 'phone_number')::numeric end as meta_phone,
           nullif(btrim(u.raw_user_meta_data ->> 'course'), '') as meta_course,
           case
             when (u.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{2}/\d{2}/\d{4}$'
               then to_char(to_date(u.raw_user_meta_data ->> 'date_of_birth', 'DD/MM/YYYY'),
                            'YYYY-MM-DD')
             when (u.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{4}-\d{2}-\d{2}$'
               then u.raw_user_meta_data ->> 'date_of_birth'
           end as meta_dob
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.registration_number is null
        or p.phone_number is null
        or p.date_of_birth is null
        or p.course is null
        or p.name in ('User', 'New User')
        or p.username like 'u\_%' or p.username like 'user\_%'
  loop
    begin
      update public.profiles p set
        name = case when p.name in ('User', 'New User') or p.name is null
                    then coalesce(r.meta_name, p.name) else p.name end,
        username = case when p.username like 'u\_%' or p.username like 'user\_%'
                        then coalesce(r.meta_username, p.username) else p.username end,
        registration_number = coalesce(p.registration_number, r.meta_reg),
        phone_number = coalesce(p.phone_number, r.meta_phone),
        course = coalesce(p.course, r.meta_course),
        date_of_birth = coalesce(p.date_of_birth, r.meta_dob)
      where p.id = r.id;
    exception when others then
      begin
        update public.profiles p set
          name = case when p.name in ('User', 'New User') or p.name is null
                      then coalesce(r.meta_name, p.name) else p.name end,
          registration_number = coalesce(p.registration_number, r.meta_reg),
          phone_number = coalesce(p.phone_number, r.meta_phone),
          date_of_birth = coalesce(p.date_of_birth, r.meta_dob)
        where p.id = r.id;
      exception when others then null;
      end;
    end;
  end loop;
end $$;

commit;
