-- Live repair 8 — Calm Space (16 Dec 2026, repair7 ke baad recheck).
-- Root cause: policy helper is_current_user ke andar student_id
-- (uuid) = text compare tha — 42883 uuid = text. Isi liye profiles
-- UPDATE, mood save/list, journal list, booking list sab fail ho
-- rahe the, jabki eq-filter wale select chal jaate the.
-- Fix live lag chuka hai; ye file usi ka record hai taaki fresh
-- database par bhi wahi haal bane. Saath mein help INSERT grant +
-- policy (signed-in help save RLS par ruk raha tha).
-- Standalone, idempotent, data delete nahi. Repair7 ke BAAD chalana.

begin;

-- is_current_user: dono type ke argument ke liye sahi compare.
-- uuid wala seedha auth.uid() se, text wala dono taraf ::text se —
-- uuid = text wala error dobara kabhi nahi.
do $$
begin
  create or replace function public.is_current_user(p_id uuid)
  returns boolean
  language sql stable security definer
  set search_path = public, pg_temp
  as $fn$ select p_id is not null and p_id = auth.uid() $fn$;
exception when others then
  raise notice 'live repair8: is_current_user(uuid) nahi bana: %', sqlerrm;
end $$;

do $$
begin
  create or replace function public.is_current_user(p_id text)
  returns boolean
  language sql stable security definer
  set search_path = public, pg_temp
  as $fn$ select p_id is not null and p_id = auth.uid()::text $fn$;
exception when others then
  raise notice 'live repair8: is_current_user(text) nahi bana: %', sqlerrm;
end $$;

-- Policy check ke liye signed-in user ko helper chalana padta hai;
-- execute band karne se sahi row bhi block ho jaati hai.
do $$
begin
  grant execute on function public.is_current_user(uuid) to authenticated;
exception when others then null;
end $$;

do $$
begin
  grant execute on function public.is_current_user(text) to authenticated;
exception when others then null;
end $$;

-- Help insert: anon + signed-in dono bhej sakte hain, sender sirf
-- khud ya null (spoof band); bind_help_sender trigger bhi hai.
-- App insert ke baad row wapas nahi maangta (select policy sirf
-- admin ke liye hai), isliye returning wala insert RLS par rukega —
-- ye jaan-boojh kar hai, help padhna sirf admin ka kaam hai.
do $$
begin
  grant insert on table public.help to anon, authenticated;
  drop policy if exists help_insert_anyone on public.help;
  create policy help_insert_anyone on public.help
    as permissive for insert to anon, authenticated
    with check (
      message is not null
      and char_length(btrim(message)) between 1 and 2000
      and (sender_id is null
           or sender_id::text = auth.uid()::text)
    );
exception when others then
  raise warning 'live repair8: help insert policy nahi bani: %', sqlerrm;
end $$;

commit;
