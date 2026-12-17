-- Login repair — Calm Space.
-- Device test: sahi account se login nahi ho raha. Teen asli wajah:
-- 1. get_login_email profiles.email deta tha; profile ka email purana/
--    alag ho to sahi password bhi reject hota hai. Ab asal auth email
--    milta hai.
-- 2. Rate limit 10/hour tha; baar-baar test karne par sahi login bhi
--    "check credentials" par ruk jata tha. Ab 30/hour.
-- 3. Profile row missing ho to app use khud banati hai (ensureProfile);
--    uske liye apni row insert/select ki policy pakki ki gayi hai.
-- Saath mein legacy lowercase profile type uppercase hote hain.
-- Standalone + idempotent; koi account/profile delete nahi hota.

begin;

create table if not exists public.login_email_attempts (
  id bigint generated always as identity primary key,
  client_key text not null,
  registration_number numeric not null,
  attempted_at timestamptz not null default now()
);
alter table public.login_email_attempts enable row level security;
revoke all on table public.login_email_attempts from public, anon, authenticated;

create or replace function public.get_login_email(reg_to_check numeric)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_recent integer;
  v_email text;
begin
  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := coalesce(
    nullif(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1), ''),
    'unknown'
  );

  delete from public.login_email_attempts
   where attempted_at < now() - interval '1 day';

  select count(*) into v_recent
    from public.login_email_attempts
   where client_key = v_ip
     and registration_number = reg_to_check
     and attempted_at > now() - interval '1 hour';

  if v_recent >= 30 then
    return null;
  end if;

  insert into public.login_email_attempts (client_key, registration_number)
  values (v_ip, reg_to_check);

  -- Asal login email auth.users mein hai; profile email purana ho
  -- sakta hai, isliye wahi pehle.
  select coalesce(u.email, p.email) into v_email
    from public.profiles p
    left join auth.users u on u.id = p.id
   where p.registration_number = reg_to_check
   limit 1;
  return v_email;
end;
$$;
revoke all on function public.get_login_email(numeric) from public;
grant execute on function public.get_login_email(numeric) to anon, authenticated;

-- Apni profile row padhna/banana hamesha allowed (login self-heal).
alter table public.profiles enable row level security;
grant select, insert, update on table public.profiles to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'profiles'
                   and policyname = 'profiles_select_own_login') then
    create policy "profiles_select_own_login" on public.profiles
      for select to authenticated
      using (id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies
                 where schemaname = 'public' and tablename = 'profiles'
                   and policyname = 'profiles_insert_own_login') then
    create policy "profiles_insert_own_login" on public.profiles
      for insert to authenticated
      with check (id = (select auth.uid()));
  end if;
end $$;

-- Legacy lowercase role theek karo (type enum ho to ye no-op hai).
do $$
declare v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
    from pg_attribute a
   where a.attrelid = 'public.profiles'::regclass and a.attname = 'type';
  if v_type = 'text' then
    update public.profiles
       set type = upper(btrim(type))
     where type is not null and type <> upper(btrim(type))
       and upper(btrim(type)) in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN');
  end if;
exception when others then null;
end $$;

commit;
