-- Login attempt guard — Calm Space (16 Dec 2026).
-- Varun ki baat: koi dusre ke account mein ghusne ki koshish kare to
-- block ho, sirf 1 minute ka timer. Server-side counting isliye hai
-- kyunki asal client IP sirf server ko dikhta hai (inet_client_addr).
-- Niyam: ek account par 10 minute mein 5 galat koshish, ya ek IP se
-- 10 minute mein 20 galat koshish -> sign-in 1 minute ke liye ruka.
-- Sahi login par us account ki galat koshishein saaf ho jati hain.
-- Table seedha kisi ko nahi khulti; sirf do RPC chalte hain.
-- Standalone + idempotent; koi data row delete nahi hota (purani
-- attempt rows 1 din baad apne aap saaf hoti hain).

begin;

create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) between 3 and 320),
  ip inet,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_email_time_idx
  on public.login_attempts (email, created_at desc);
create index if not exists login_attempts_ip_time_idx
  on public.login_attempts (ip, created_at desc);

alter table public.login_attempts enable row level security;
revoke all on table public.login_attempts from public, anon, authenticated;

create or replace function public.login_blocked_until(p_email text)
returns timestamptz
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_ip inet := inet_client_addr();
  v_last timestamptz;
  v_count integer;
begin
  -- Account: pichhli 5 galat koshish 10 minute ke andar hui hon to
  -- aakhiri galat koshish se 1 minute tak ruka.
  select max(created_at), count(*) into v_last, v_count
    from (
      select created_at from public.login_attempts
       where email = v_email and not success
         and created_at > now() - interval '10 minutes'
       order by created_at desc limit 5
    ) recent;
  if v_count >= 5 and v_last + interval '1 minute' > now() then
    return v_last + interval '1 minute';
  end if;

  -- IP: ek hi address se 20 galat koshish (alag-alag account par bhi).
  if v_ip is not null then
    select max(created_at), count(*) into v_last, v_count
      from (
        select created_at from public.login_attempts
         where ip = v_ip and not success
           and created_at > now() - interval '10 minutes'
         order by created_at desc limit 20
      ) recent_ip;
    if v_count >= 20 and v_last + interval '1 minute' > now() then
      return v_last + interval '1 minute';
    end if;
  end if;

  return null;
end;
$$;
revoke all on function public.login_blocked_until(text)
  from public, anon, authenticated;

create or replace function public.login_block_status(p_email text)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'blocked_until', public.login_blocked_until(p_email));
$$;
revoke all on function public.login_block_status(text) from public;
grant execute on function public.login_block_status(text)
  to anon, authenticated;

create or replace function public.record_login_attempt(
  p_email text, p_success boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email = '' or char_length(v_email) > 320 then
    return jsonb_build_object('blocked_until', null);
  end if;

  insert into public.login_attempts (email, ip, success)
  values (v_email, inet_client_addr(), coalesce(p_success, false));

  if coalesce(p_success, false) then
    -- Sahi login: is account ki purani galat koshishein saaf.
    delete from public.login_attempts
     where email = v_email and not success;
  end if;

  -- Purani rows ki safai, table phoolti nahi hai.
  delete from public.login_attempts
   where created_at < now() - interval '1 day';

  return jsonb_build_object(
    'blocked_until', public.login_blocked_until(v_email));
end;
$$;
revoke all on function public.record_login_attempt(text, boolean) from public;
grant execute on function public.record_login_attempt(text, boolean)
  to anon, authenticated;

commit;
