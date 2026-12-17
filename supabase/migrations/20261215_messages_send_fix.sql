-- Messages send fix — Calm Space.
-- Device test: sending a message (incl. to a person found via search)
-- showed "Message not confirmed" every time. Live messages policies
-- predate people-search: insert/select rules could reject a new
-- contact or filter the returned row. This standalone migration sets
-- one clear rule set: any signed-in user may message any existing
-- profile (unless blocked), participants read their own chats, the
-- receiver marks read, either participant deletes. It also makes
-- sure PEER/ADMIN sender types exist if sender_type is an enum.
-- Idempotent; no message rows are touched.

-- Enum values first, outside the transaction (ALTER TYPE ... ADD
-- VALUE cannot run inside a transaction block on older Postgres).
do $$
declare v_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_type
    from pg_attribute a
   where a.attrelid = 'public.messages'::regclass
     and a.attname = 'sender_type';
  if v_type is not null and exists (
    select 1 from pg_type t where t.typname = split_part(v_type, '.', 2)
      and t.typtype = 'e'
  ) then
    execute format('alter type %s add value if not exists %L', v_type, 'PEER');
    execute format('alter type %s add value if not exists %L', v_type, 'ADMIN');
    execute format('alter type %s add value if not exists %L', v_type, 'STUDENT');
    execute format('alter type %s add value if not exists %L', v_type, 'EXPERT');
  end if;
exception when others then null;
end $$;

begin;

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
  using (sender_id = auth.uid() or receiver_id = auth.uid());

-- Send to any existing profile; blocked pairs cannot message.
-- The block check is added only when user_blocks exists live.
do $$
begin
  if to_regclass('public.user_blocks') is not null then
    execute $pol$
      create policy "messages_insert_own" on public.messages
        for insert to authenticated
        with check (
          sender_id = auth.uid()
          and receiver_id <> auth.uid()
          and exists (select 1 from public.profiles where id = receiver_id)
          and not exists (
            select 1 from public.user_blocks
            where (blocker_id = receiver_id and blocked_id = auth.uid())
               or (blocker_id = auth.uid() and blocked_id = receiver_id)
          )
        )
    $pol$;
  else
    execute $pol$
      create policy "messages_insert_own" on public.messages
        for insert to authenticated
        with check (
          sender_id = auth.uid()
          and receiver_id <> auth.uid()
          and exists (select 1 from public.profiles where id = receiver_id)
        )
    $pol$;
  end if;
end $$;

create policy "messages_update_receiver" on public.messages
  for update to authenticated
  using (receiver_id = auth.uid())
  with check (receiver_id = auth.uid());

create policy "messages_delete_participant" on public.messages
  for delete to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

commit;
