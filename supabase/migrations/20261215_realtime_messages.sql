-- Realtime for chat: without the publication entry,
-- postgres_changes subscriptions silently receive nothing and chat
-- only updates on poll/reopen. Idempotent.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'community_post'
  ) then
    alter publication supabase_realtime add table public.community_post;
  end if;
end $$;

-- Full row payloads on UPDATE (read receipts) as well as INSERT.
alter table public.messages replica identity full;
