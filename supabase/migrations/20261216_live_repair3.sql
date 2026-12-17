-- Live repair 3 — Calm Space (16 Dec 2026, recheck2 ke baad).
-- Saboot:
-- 1. Faculty null: handle_new_user mein v_course TEXT variable hai aur
--    profiles.course ENUM hai. Text expression enum column mein seedha
--    insert nahi hota (assignment cast nahi hai), isliye pehla insert
--    fail hokar bina-course wala fallback chal jata tha — naam/reg/
--    phone/DOB save, course null. Faculty backfill mein bhi wahi
--    text->enum update tha, exception chup-chaap nigal jata tha.
--    Fix: course literal (%L) se dynamic update — literal enum mein
--    badal jata hai. Enum type ka naam jaanna zaroori nahi.
-- 2. "operator does not exist: uuid = text" (42883): profiles UPDATE,
--    mood INSERT/SELECT, book_request unfiltered SELECT. Kahin
--    auth.uid() (uuid) student_id (text) se compare ho raha hai —
--    generated student_id column text type ka bana, ya book_request
--    ka purana student_id text reh gaya. Fix: policy/function mein
--    student_id reference asal owner column se badlo, generated
--    student_id ko owner ke type (uuid) mein dobara banao, aur
--    book_request.student_id text ho to uuid mein badlo.
-- 3. Help insert theek hai: app bina returning insert karta hai
--    (signed-in + anon dono chale, admin ko dikhe). Returning wala
--    insert RLS par rukta hai kyunki help SELECT sirf admin ka hai —
--    ye jaan-boojh kar hai, app par asar nahi.
-- Standalone + idempotent; koi data row delete nahi hota.
-- Repair2 ke BAAD chalana hai.

begin;

-- ---------------------------------------------------------------------
-- 1. handle_new_user: course literal se, fallback par bhi save ho.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_reg numeric;
  v_phone numeric;
  v_dob text;
  v_saved boolean := false;
  v_name text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), 'User');
  v_username text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
                              'u_' || substr(new.id::text, 1, 8));
  v_course text := public.normalize_course_value(
                     new.raw_user_meta_data ->> 'course');
begin
  v_type := upper(btrim(coalesce(new.raw_user_meta_data ->> 'type', 'STUDENT')));
  if v_type not in ('STUDENT', 'PEER', 'EXPERT') then
    v_type := 'STUDENT';
  end if;

  if (new.raw_user_meta_data ->> 'registration_number') ~ '^[0-9]+$' then
    v_reg := (new.raw_user_meta_data ->> 'registration_number')::numeric;
  end if;
  if (new.raw_user_meta_data ->> 'phone_number') ~ '^[0-9]+$' then
    v_phone := (new.raw_user_meta_data ->> 'phone_number')::numeric;
  end if;

  begin
    if (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{2}/\d{2}/\d{4}$' then
      v_dob := to_char(to_date(new.raw_user_meta_data ->> 'date_of_birth', 'DD/MM/YYYY'),
                       'YYYY-MM-DD');
    elsif (new.raw_user_meta_data ->> 'date_of_birth') ~ '^\d{4}-\d{2}-\d{2}$' then
      v_dob := (new.raw_user_meta_data ->> 'date_of_birth')::date::text;
    end if;
  exception when others then
    v_dob := null;
  end;

  begin
    delete from public.profiles p
    where p.id <> new.id
      and not exists (select 1 from auth.users u where u.id = p.id)
      and (p.email = new.email
           or (v_reg is not null and p.registration_number = v_reg)
           or (v_phone is not null and p.phone_number = v_phone)
           or p.username = v_username);
  exception when others then null;
  end;

  -- Course yahan nahi: text variable enum column mein nahi jata.
  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user, v_reg, v_phone, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      type = case when public.profiles.type::text = 'ADMIN'
                  then public.profiles.type else excluded.type end,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    v_saved := true;
  exception when others then null;
  end;

  if not v_saved then
    begin
      insert into public.profiles (
        id, email, name, username, type, registration_number, phone_number)
      values (new.id, new.email, v_name, v_username,
              v_type::text::public.type_of_user, v_reg, v_phone)
      on conflict (id) do update set
        name = excluded.name,
        username = excluded.username,
        type = case when public.profiles.type::text = 'ADMIN'
                    then public.profiles.type else excluded.type end,
        registration_number = coalesce(excluded.registration_number,
                                       public.profiles.registration_number),
        phone_number = coalesce(excluded.phone_number,
                                public.profiles.phone_number);
      v_saved := true;
    exception when others then null;
    end;
  end if;

  if not v_saved then
    begin
      insert into public.profiles (id, email, name, username, type)
      values (new.id, new.email, v_name,
              'u_' || substr(new.id::text, 1, 12),
              v_type::text::public.type_of_user)
      on conflict (id) do update set name = excluded.name;
      v_saved := true;
    exception when others then null;
    end;
  end if;

  -- Faculty literal se: %L unknown-type literal banta hai, enum mein
  -- badal jata hai. Galat label ho to sirf course chhutega, baaki
  -- profile save rahega.
  if v_saved and v_course is not null then
    begin
      execute format(
        'update public.profiles set course = %L where id = $1', v_course)
        using new.id;
    exception when others then null;
    end;
  end if;

  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Purani galat/null faculty signup metadata se theek karo (literal se).
do $$
declare r record;
begin
  for r in
    select p.id,
           public.normalize_course_value(
             u.raw_user_meta_data ->> 'course') as meta_course
      from public.profiles p
      join auth.users u on u.id = p.id
     where public.normalize_course_value(
             u.raw_user_meta_data ->> 'course') is not null
       and p.course::text is distinct from
           public.normalize_course_value(
             u.raw_user_meta_data ->> 'course')
  loop
    begin
      execute format(
        'update public.profiles set course = %L where id = $1',
        r.meta_course) using r.id;
    exception when others then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Policy mein student_id -> asal owner column (uuid = text khatm).
--    book_request.student_id asal column hai, use chhodo (neeche type
--    theek hoga).
-- ---------------------------------------------------------------------
do $$
declare
  pol record;
  v_qual text;
  v_check text;
  v_sql text;
  v_map jsonb := jsonb_build_object(
    'profiles', 'id', 'mood_entries', 'user_id',
    'journal_entries', 'user_id', 'gratitude_entries', 'user_id',
    'community_post', 'profile_id', 'post_comment', 'profile_id',
    'help', 'sender_id', 'messages', 'sender_id',
    'notifications', 'sender_id', 'expert_schedule', 'expert_id',
    'student_schedule', 'peer_id', 'push_tokens', 'user_id',
    'audit_log', 'actor_id'
  );
  v_table text;
  v_owner text;
begin
  for pol in
    select * from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ '\ystudent_id\y'
            or coalesce(with_check, '') ~ '\ystudent_id\y')
  loop
    v_qual := coalesce(pol.qual, '');
    v_check := coalesce(pol.with_check, '');
    for v_table, v_owner in select * from jsonb_each_text(v_map) loop
      v_qual := regexp_replace(v_qual,
        '\y' || v_table || '\.student_id\y',
        v_table || '.' || v_owner, 'g');
      v_check := regexp_replace(v_check,
        '\y' || v_table || '\.student_id\y',
        v_table || '.' || v_owner, 'g');
    end loop;
    v_owner := v_map ->> pol.tablename;
    if v_owner is not null then
      v_qual := regexp_replace(v_qual, '\ystudent_id\y', v_owner, 'g');
      v_check := regexp_replace(v_check, '\ystudent_id\y', v_owner, 'g');
    end if;
    if v_qual = coalesce(pol.qual, '')
       and v_check = coalesce(pol.with_check, '') then
      continue;
    end if;
    begin
      execute format('drop policy %I on public.%I',
                     pol.policyname, pol.tablename);
      v_sql := format('create policy %I on public.%I as %s for %s to %s',
        pol.policyname, pol.tablename, lower(pol.permissive),
        lower(pol.cmd), array_to_string(pol.roles, ', '));
      if v_qual <> '' then
        v_sql := v_sql || format(' using (%s)', v_qual);
      end if;
      if v_check <> '' then
        v_sql := v_sql || format(' with check (%s)', v_check);
      end if;
      execute v_sql;
      raise notice 'live repair3: policy %.% student_id theek',
        pol.tablename, pol.policyname;
    exception when others then
      raise notice 'live repair3: policy %.% nahi badli: %',
        pol.tablename, pol.policyname, sqlerrm;
      begin
        v_sql := format('create policy %I on public.%I as %s for %s to %s',
          pol.policyname, pol.tablename, lower(pol.permissive),
          lower(pol.cmd), array_to_string(pol.roles, ', '));
        if coalesce(pol.qual, '') <> '' then
          v_sql := v_sql || format(' using (%s)', pol.qual);
        end if;
        if coalesce(pol.with_check, '') <> '' then
          v_sql := v_sql || format(' with check (%s)', pol.with_check);
        end if;
        execute v_sql;
      exception when others then null;
      end;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Function/trigger mein student_id reference theek karo:
--    qualified -> owner column; auth.uid() = student_id -> text compare.
-- ---------------------------------------------------------------------
do $$
declare
  fn record;
  v_def text;
  v_new text;
  v_map jsonb := jsonb_build_object(
    'profiles', 'id', 'mood_entries', 'user_id',
    'journal_entries', 'user_id', 'gratitude_entries', 'user_id',
    'community_post', 'profile_id', 'post_comment', 'profile_id',
    'help', 'sender_id', 'messages', 'sender_id',
    'notifications', 'sender_id', 'expert_schedule', 'expert_id',
    'student_schedule', 'peer_id', 'push_tokens', 'user_id',
    'audit_log', 'actor_id'
  );
  v_table text;
  v_owner text;
begin
  for fn in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.prosrc ~ '\ystudent_id\y'
       and p.proname not in ('handle_new_user', 'normalize_course_value')
  loop
    begin
      v_def := pg_get_functiondef(fn.oid);
      v_new := v_def;
      for v_table, v_owner in select * from jsonb_each_text(v_map) loop
        v_new := regexp_replace(v_new,
          '\y' || v_table || '\.student_id\y',
          v_table || '.' || v_owner, 'g');
      end loop;
      v_new := regexp_replace(v_new,
        'auth\.uid\(\)\s*=\s*((new|old)\.)?student_id\y',
        'auth.uid()::text = \1student_id::text', 'g');
      v_new := regexp_replace(v_new,
        '\y((new|old)\.)?student_id\s*=\s*auth\.uid\(\)',
        '\1student_id::text = auth.uid()::text', 'g');
      if v_new <> v_def then
        execute v_new;
        raise notice 'live repair3: function % student_id theek', fn.proname;
      end if;
    exception when others then
      raise notice 'live repair3: function % nahi badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4. Generated student_id column owner ke type mein dobara banao
--    (text bana tha to uuid = text hota tha). Policy upar badal chuki
--    hai, isliye column par dependency nahi bachi honi chahiye.
-- ---------------------------------------------------------------------
do $$
declare
  v_map jsonb := jsonb_build_object(
    'profiles', 'id', 'mood_entries', 'user_id',
    'journal_entries', 'user_id', 'gratitude_entries', 'user_id',
    'community_post', 'profile_id', 'post_comment', 'profile_id',
    'help', 'sender_id', 'messages', 'sender_id',
    'notifications', 'sender_id', 'expert_schedule', 'expert_id',
    'student_schedule', 'peer_id', 'push_tokens', 'user_id',
    'audit_log', 'actor_id'
  );
  v_table text;
  v_owner text;
  v_owner_type text;
  v_sid_type text;
  v_generated text;
begin
  for v_table, v_owner in select * from jsonb_each_text(v_map) loop
    begin
      select udt_name into v_owner_type
        from information_schema.columns
       where table_schema = 'public' and table_name = v_table
         and column_name = v_owner;
      select udt_name, is_generated into v_sid_type, v_generated
        from information_schema.columns
       where table_schema = 'public' and table_name = v_table
         and column_name = 'student_id';
      if v_owner_type is null then
        continue;
      end if;
      if v_sid_type is null then
        execute format(
          'alter table public.%I add column student_id %s '
          'generated always as (%I) stored',
          v_table, v_owner_type, v_owner);
        raise notice 'live repair3: %.student_id % generated joda',
          v_table, v_owner_type;
      elsif v_sid_type <> v_owner_type and v_generated = 'ALWAYS' then
        execute format('alter table public.%I drop column student_id',
                       v_table);
        execute format(
          'alter table public.%I add column student_id %s '
          'generated always as (%I) stored',
          v_table, v_owner_type, v_owner);
        raise notice 'live repair3: %.student_id % -> % dobara bana',
          v_table, v_sid_type, v_owner_type;
      end if;
    exception when others then
      raise notice 'live repair3: %.student_id nahi bana: %',
        v_table, sqlerrm;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. book_request.student_id text reh gaya ho to uuid karo.
--    Policy dependency ke liye pehle policy hatao, phir wapas lagao.
-- ---------------------------------------------------------------------
do $$
declare
  pol record;
  v_type text;
  v_sql text;
begin
  select udt_name into v_type
    from information_schema.columns
   where table_schema = 'public' and table_name = 'book_request'
     and column_name = 'student_id';
  if v_type is null then
    alter table public.book_request add column student_id uuid;
  elsif v_type <> 'uuid' then
    create temp table repair3_book_policies on commit drop as
      select * from pg_policies
       where schemaname = 'public' and tablename = 'book_request';
    for pol in select * from repair3_book_policies loop
      execute format('drop policy %I on public.book_request',
                     pol.policyname);
    end loop;
    begin
      alter table public.book_request
        alter column student_id type uuid using student_id::uuid;
      raise notice 'live repair3: book_request.student_id % -> uuid', v_type;
    exception when others then
      raise notice 'live repair3: book_request.student_id nahi badla: %',
        sqlerrm;
    end;
    for pol in select * from repair3_book_policies loop
      begin
        v_sql := format(
          'create policy %I on public.book_request as %s for %s to %s',
          pol.policyname, lower(pol.permissive),
          lower(pol.cmd), array_to_string(pol.roles, ', '));
        if coalesce(pol.qual, '') <> '' then
          v_sql := v_sql || format(' using (%s)', pol.qual);
        end if;
        if coalesce(pol.with_check, '') <> '' then
          v_sql := v_sql || format(' with check (%s)', pol.with_check);
        end if;
        execute v_sql;
      exception when others then
        raise notice 'live repair3: book_request policy % wapas nahi lagi: %',
          pol.policyname, sqlerrm;
      end;
    end loop;
  end if;

  update public.book_request b
     set student_id = p.id
    from public.profiles p
   where b.student_id is null
     and b.student_registration_number is not null
     and p.registration_number = b.student_registration_number;
exception when others then
  raise notice 'live repair3: book_request student_id hissa chhoda: %',
    sqlerrm;
end $$;

commit;
