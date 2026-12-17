-- Policy helper grants — Calm Space.
-- Live test (16 Dec 2026, 2 test accounts): book_request,
-- mood_entries, journal_entries, push_tokens aur profiles update
-- par "permission denied for function is_current_user" aaya.
-- Warnings cleanup ne security-definer functions ka execute band
-- kiya, lekin is_current_user policy helper keep-list mein nahi
-- tha — policy jaanch ke liye signed-in user ko use chalana padta
-- hai, warna sahi row bhi ruk jati hai (mood/journal save, booking
-- list, profile update sab band).
-- Ye migration: policy mein istemaal hone wale har public helper
-- function ko authenticated execute wapas deti hai. Helper sirf
-- haan/naa ya apni pehchan deta hai, data nahi khulta; RLS shartein
-- waisi hi rehti hain.
-- Standalone + idempotent; koi data row nahi chhuta.

begin;

do $$
declare f record;
begin
  for f in
    select distinct p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and (
         p.proname = 'is_current_user'
         or exists (
           select 1 from pg_policies pol
            where pol.schemaname = 'public'
              and (coalesce(pol.qual, '') like '%' || p.proname || '(%'
                   or coalesce(pol.with_check, '') like '%' || p.proname || '(%')
         )
       )
  loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

commit;
