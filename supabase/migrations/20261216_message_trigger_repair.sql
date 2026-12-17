-- Message trigger repair — Calm Space.
-- Live jaanch (16 Dec 2026): messages par purana trigger
-- trigger_notify_new_message tha jiska function profiles.full_name
-- aur NEW.message_text padhta tha — dono column hai hi nahi, isliye
-- har message insert trigger mein gir jata tha ("Message not sent").
-- Push notification app send-push se bhejti hai, is trigger ki
-- zaroorat nahi. Function ko surakshit bana diya gaya hai taaki
-- message kabhi trigger ki wajah se na ruke. Live par lag chuka hai;
-- ye file record ke liye hai, dobara chalana surakshit hai.
begin;
create or replace function public.notify_new_message()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  return new;
exception when others then return new;
end $$;
revoke all on function public.notify_new_message() from public, anon, authenticated;
commit;
