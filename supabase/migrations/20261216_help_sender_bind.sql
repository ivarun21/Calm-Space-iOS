-- Help sender binding — Calm Space.
-- help.sender_id / sender_name / sender_type were written by the
-- client, so any signed-in (or anonymous) caller could insert a help
-- row claiming to be someone else — e.g. an expert or admin — and
-- admins reading the queue would trust it. This standalone migration
-- binds the three columns to the authenticated user with a BEFORE
-- INSERT trigger that overwrites whatever the client sent:
--   * signed in  -> sender_id = auth.uid(), sender_name/sender_type
--     copied from that user's own profile row (null when the profile
--     row is missing — never the client-supplied values);
--   * anonymous  -> all three forced to null (pre-login help stays
--     anonymous, it just cannot impersonate anyone).
-- Idempotent and safe to apply before or after
-- 20261215_help_rls.sql / 20261216_journal_gratitude_help_sender.sql:
-- it only ensures the columns exist and (re)creates its own function
-- and trigger. It does not touch RLS policies or existing rows.

begin;

create table if not exists public.help (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.help add column if not exists sender_id uuid;
alter table public.help add column if not exists sender_name text;
alter table public.help add column if not exists sender_type text;

-- Security definer so the profile lookup is not blocked by profiles
-- RLS; search_path pinned so it cannot be hijacked.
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
begin
  if v_uid is null then
    new.sender_id := null;
    new.sender_name := null;
    new.sender_type := null;
    return new;
  end if;

  select p.name, p.type::text
    into v_name, v_type
    from public.profiles p
   where p.id = v_uid;

  new.sender_id := v_uid;
  new.sender_name := v_name;
  new.sender_type := v_type;
  return new;
end;
$$;

revoke all on function public.bind_help_sender() from public, anon, authenticated;

drop trigger if exists bind_help_sender on public.help;
create trigger bind_help_sender
  before insert on public.help
  for each row execute function public.bind_help_sender();

commit;
