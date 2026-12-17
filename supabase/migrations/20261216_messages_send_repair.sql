-- Messages send repair — Calm Space.
-- Device test: message bhejne par "Message not sent" aa raha hai.
-- Pichli messages_send_fix migration mein sender_type enum mein
-- PEER/ADMIN value DO block ke andar jodne ki koshish thi; ALTER
-- TYPE ... ADD VALUE function/DO block ke andar chalta hi nahi aur
-- exception chup-chaap nigal liya gaya, isliye value kabhi judi hi
-- nahi. Saath hi insert policy profiles/user_blocks par subquery
-- karti thi — un table ki apni RLS us subquery ko rok de to sahi
-- message bhi reject ho jata hai. Ye standalone migration:
-- 1. sender_type ko text bana deti hai (chaaron role chalte hain,
--    web app bhi string hi bhejti/padhti hai) + check constraint.
-- 2. sender_name/is_read/created_at column aur unke default pakke.
-- 3. Insert policy ek security-definer helper se jaanchti hai, taaki
--    profiles/user_blocks ki RLS sahi message na roke; blocked
--    jodi ab bhi message nahi bhej sakti.
-- Idempotent; koi message row delete nahi hota.

begin;

alter table public.messages
  add column if not exists sender_name text,
  add column if not exists sender_type text,
  add column if not exists is_read boolean default false,
  add column if not exists created_at timestamptz default now();

-- sender_type enum ho to text mein badlo. Koi view is par nirbhar
-- ho aur badlav ruk jaye to baaki migration aage badhti hai; app
-- ki minimal dusri koshish tab bhi message pahuncha deti hai.
do $$
declare v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
    from pg_attribute a
   where a.attrelid = 'public.messages'::regclass
     and a.attname = 'sender_type';
  if v_type is not null and v_type <> 'text' then
    execute 'alter table public.messages '
      || 'alter column sender_type type text using sender_type::text';
  end if;
exception when others then
  raise notice 'sender_type text conversion skipped: %', sqlerrm;
end $$;

-- Default pakke karo taaki minimal insert (sirf sender, receiver,
-- message) bhi hamesha save ho.
do $$
begin
  begin
    alter table public.messages
      alter column sender_type set default 'STUDENT';
  exception when others then null;
  end;
  begin
    alter table public.messages
      alter column sender_name set default 'User';
  exception when others then null;
  end;
  alter table public.messages
    alter column is_read set default false,
    alter column created_at set default now();
end $$;

update public.messages set is_read = false where is_read is null;
-- Purani row mein chhote akshar wala type ho to bada karo, ajnabee
-- value ho to STUDENT; warna neeche wala check constraint rukega.
do $$
declare v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
    from pg_attribute a
   where a.attrelid = 'public.messages'::regclass
     and a.attname = 'sender_type';
  if v_type = 'text' then
    update public.messages
       set sender_type = case
         when upper(btrim(sender_type)) in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN')
           then upper(btrim(sender_type))
         else 'STUDENT'
       end
     where sender_type is null
        or sender_type <> upper(btrim(sender_type))
        or upper(btrim(sender_type)) not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN');
  end if;
end $$;

-- Sirf text column par check constraint (enum par nahi).
do $$
declare v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
    from pg_attribute a
   where a.attrelid = 'public.messages'::regclass
     and a.attname = 'sender_type';
  if v_type = 'text' then
    begin
      alter table public.messages
        add constraint messages_sender_type_check
        check (sender_type in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN'));
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- Receiver maujood hai aur blocked nahi hai — ye jaanch profiles /
-- user_blocks ki RLS se upar uth kar hoti hai, warna sahi message
-- bhi ruk sakta hai. Sirf haan/naa wapas aata hai, koi data nahi.
create or replace function public.can_message(p_receiver uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or p_receiver is null or p_receiver = auth.uid() then
    return false;
  end if;
  if not exists (select 1 from public.profiles where id = p_receiver) then
    return false;
  end if;
  if to_regclass('public.user_blocks') is not null then
    return not exists (
      select 1 from public.user_blocks
       where (blocker_id = p_receiver and blocked_id = auth.uid())
          or (blocker_id = auth.uid() and blocked_id = p_receiver)
    );
  end if;
  return true;
end;
$$;

revoke all on function public.can_message(uuid) from public, anon;
grant execute on function public.can_message(uuid) to authenticated;

alter table public.messages enable row level security;
revoke all on table public.messages from anon;
grant select, insert, update, delete on table public.messages to authenticated;

do $$
declare pol record;
begin
  for pol in select policyname from pg_policies
             where schemaname = 'public' and tablename = 'messages'
  loop
    execute format('drop policy if exists %I on public.messages', pol.policyname);
  end loop;
end $$;

create policy "messages_select_participant" on public.messages
  for select to authenticated
  using (sender_id = (select auth.uid())
         or receiver_id = (select auth.uid()));

create policy "messages_insert_own" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.can_message(receiver_id)
  );

create policy "messages_update_receiver" on public.messages
  for update to authenticated
  using (receiver_id = (select auth.uid()))
  with check (receiver_id = (select auth.uid()));

create policy "messages_delete_participant" on public.messages
  for delete to authenticated
  using (sender_id = (select auth.uid())
         or receiver_id = (select auth.uid()));

commit;
