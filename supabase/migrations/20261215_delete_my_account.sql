-- Account deletion without the Edge Function — Calm Space.
-- Device test: deleting the account always failed with a generic
-- connection message. The client calls the delete-user-auth Edge
-- Function, which is not deployed on the live project (only
-- book-session is), so every deletion died before it started.
-- This standalone RPC is the fallback: the caller can delete only
-- their own account (auth.uid(), never a client-supplied id), rows
-- first in the same order as the Edge Function plan, auth user last,
-- so a failure leaves the account able to retry. Missing legacy
-- tables/columns are skipped instead of blocking deletion.
-- Idempotent; safe to apply any time. Deploying delete-user-auth
-- later stays compatible — the client tries it first.

begin;

create or replace function public.delete_my_account()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reg numeric;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  select registration_number into v_reg
    from public.profiles where id = v_uid;

  -- Each step is guarded: a table/column that was never deployed
  -- holds no user data and must not block deletion.
  begin delete from public.push_tokens where user_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.mood_entries where user_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.post_comment where profile_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.community_post where profile_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.notifications where sender_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.messages
    where sender_id = v_uid or receiver_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.book_request
    where student_id = v_uid or expert_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.expert_schedule where expert_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  begin delete from public.student_schedule where peer_id = v_uid;
  exception when undefined_table or undefined_column then null; end;

  if v_reg is not null then
    begin delete from public.student_locations where student_reg = v_reg;
    exception when undefined_table or undefined_column then null; end;

    begin delete from public.community_post where user_id = v_reg::text;
    exception when undefined_table or undefined_column then null; end;

    begin delete from public.post_comment where user_id = v_reg::text;
    exception when undefined_table or undefined_column then null; end;

    begin delete from public.book_request
      where expert_registration_number = v_reg::text;
    exception when undefined_table or undefined_column then null; end;
  end if;

  -- Profile last among table deletes, auth user after: if anything
  -- above failed the account still exists and deletion can retry.
  delete from public.profiles where id = v_uid;
  delete from auth.users where id = v_uid;

  return true;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
