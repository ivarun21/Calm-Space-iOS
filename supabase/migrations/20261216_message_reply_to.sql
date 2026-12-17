-- Message reply (quote-reply) — Calm Space.
-- Varun ne manga: chat mein kisi message ka jawab usi message ko
-- quote karke bhejna (swipe / long-press).
-- messages.reply_to = asal message ki id. Quote ka text app loaded
-- messages se dikhata hai, isliye:
--   * purana APK reply_to ko jaanta hi nahi, use saada message
--     dikhta hai — kuch tootta nahi;
--   * naya APK migration se pehle bhi chalta hai (reply_to reject
--     ho to quote chhod kar message bhej deta hai).
-- Asal message delete ho jaye to reply_to null ho jata hai, jawab
-- wala message bana rehta hai.
-- Trigger: reply_to sirf usi conversation ke message ka ho sakta
-- hai (sender/receiver ki jodi wahi, kisi bhi direction mein);
-- dusri chat ka message quote karne ki koshish par reply_to chup-
-- chaap null ho jata hai, message phir bhi save hota hai.
-- Standalone + idempotent; koi purana data row nahi chhuta.

begin;

alter table public.messages
  add column if not exists reply_to uuid
    references public.messages (id) on delete set null;

create index if not exists messages_reply_to_idx
  on public.messages (reply_to)
  where reply_to is not null;

create or replace function public.bind_message_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reply_to is not null then
    if new.reply_to = new.id or not exists (
      select 1
        from public.messages m
       where m.id = new.reply_to
         and (
           (m.sender_id = new.sender_id and m.receiver_id = new.receiver_id)
           or (m.sender_id = new.receiver_id and m.receiver_id = new.sender_id)
         )
    ) then
      new.reply_to := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trigger_bind_message_reply on public.messages;
create trigger trigger_bind_message_reply
  before insert on public.messages
  for each row execute function public.bind_message_reply();

commit;
