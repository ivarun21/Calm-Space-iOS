-- Role lock (16 Dec 2026, Varun): naya account hamesha STUDENT
-- banega, aur baad mein user khud apna role nahi badal sakega.
-- Peer/Expert banana admin ka kaam hai, admin panel se hoga.
-- App se role switcher hata diya gaya hai; ye guard database taraf
-- bhi wahi rok lagata hai taaki API se bhi role na badle.
-- Admin panel se admin dusre user ka role pehle jaise badal sakega,
-- aur SQL editor / service role (auth.uid() null) bhi chalega.
-- Baaki profile fields (name, phone, bio, photo) pehle jaise edit
-- honge — trigger sirf type badalne par chalta hai.
-- NOT applied live yet: Varun ki haan ke baad chalana hai.

begin;

create or replace function public.guard_profile_type()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    -- Signup trigger STUDENT bhejta hai. App/API se seedha PEER,
    -- EXPERT ya ADMIN insert bhi STUDENT banega; sirf admin ya
    -- SQL editor / service role (auth.uid() null) dusra role
    -- de sakta hai.
    if auth.uid() is not null and not public.is_admin() then
      new.type := 'STUDENT';
    elsif new.type::text not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN') then
      new.type := 'STUDENT';
    end if;
    return new;
  end if;
  if new.type::text is distinct from old.type::text then
    if auth.uid() is null then
      return new;
    end if;
    if public.is_admin() and auth.uid() <> old.id then
      return new;
    end if;
    raise exception 'Only an admin can change user roles';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type() from public, anon, authenticated;

drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type
  before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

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
  v_course text := public.normalize_course_value(
                     new.raw_user_meta_data ->> 'course');
begin
  -- Naya account hamesha STUDENT. Signup mein PEER / EXPERT / ADMIN
  -- bhejne par bhi STUDENT hi banega; peer/expert admin panel se
  -- admin banata hai.
  v_type := 'STUDENT';

  if (new.raw_user_meta_data ->> 'registration_number') ~ '^[0-9]+$' then
    v_reg := (new.raw_user_meta_data ->> 'registration_number')::numeric;
  end if;
  if (new.raw_user_meta_data ->> 'phone_number') ~ '^[0-9]+$' then
    v_phone := (new.raw_user_meta_data ->> 'phone_number')::numeric;
  end if;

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
      type = case when public.profiles.type::text = 'ADMIN'
                  then public.profiles.type else excluded.type end,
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

  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      type = case when public.profiles.type::text = 'ADMIN'
                  then public.profiles.type else excluded.type end,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

  begin
    insert into public.profiles (
      id, email, name, username, type, registration_number, phone_number)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      type = case when public.profiles.type::text = 'ADMIN'
                  then public.profiles.type else excluded.type end,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number);
    return new;
  exception when others then null;
  end;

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

commit;
