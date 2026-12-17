-- Live repair 2 — Calm Space (16 Dec 2026 dobara jaanch).
-- Saboot ke saath tooti cheezein:
-- 1. Signup metadata type=ADMIN ab bhi ADMIN banata tha: guard trigger
--    auth.uid() null par chhod deta tha, aur auth trigger ke andar
--    auth.uid() hota hi nahi. Ab handle_new_user khud type rokta hai:
--    STUDENT/PEER/EXPERT chalega, ADMIN kabhi signup se nahi.
--    Profile se khud role badalna bhi in teenon ke beech chalega;
--    ADMIN sirf maujooda admin ya SQL editor de sakta hai.
-- 2. profiles UPDATE, mood_entries INSERT, book_request SELECT ab bhi
--    "column student_id does not exist" (42703) dete the. Policy
--    marammat ke baad bhi koi purana trigger/function/policy hissa
--    student_id maang raha hai. Isliye: toote trigger hatao, qualified
--    student_id reference asal owner column se badlo (policy +
--    function), aur har owner table par student_id generated column
--    jodo taaki bacha-khucha purana reference bhi chal jaye.
-- 3. Booking cancel: status constraint 'cancelled'/'canceled' dono
--    reject karta tha. Enum ho to value jodo, check ho to dobara banao.
-- 4. journal_entries.content NOT NULL hai, app text bhejta hai:
--    content ka NOT NULL hatao, text<->content sync trigger lagao.
-- 5. Faculty galat save: kuch app value enum label se mel nahi khaati
--    thi (COMMERCE_MANAGEMENT vs COMMERCE_AND_MANAGEMENT), insert
--    fail hokar fallback course chhod deta tha aur default Commerce
--    aa jata tha. Alias normalize + enum jaanch + default hatao +
--    metadata se marammat.
-- Standalone + idempotent; koi data row delete nahi hota.

-- Enum value jodna transaction ke bahar surakshit hai.
do $$
declare
  v_type regtype;
  v_label text;
begin
  select a.atttypid::regtype into v_type
    from pg_attribute a
   where a.attrelid = 'public.book_request'::regclass
     and a.attname = 'status' and not a.attisdropped;
  if v_type is not null and exists (
    select 1 from pg_type t where t.oid = v_type::oid and t.typtype = 'e'
  ) then
    foreach v_label in array array['pending','approved','rejected',
                                   'cancelled','complete','completed']
    loop
      execute format('alter type %s add value if not exists %L',
                     v_type, v_label);
    end loop;
  end if;

  select a.atttypid::regtype into v_type
    from pg_attribute a
   where a.attrelid = 'public.profiles'::regclass
     and a.attname = 'course' and not a.attisdropped;
  if v_type is not null and exists (
    select 1 from pg_type t where t.oid = v_type::oid and t.typtype = 'e'
  ) then
    foreach v_label in array array[
      'FACULTY_OF_COMMERCE_AND_MANAGEMENT',
      'FACULTY_OF_HOTEL_AND_TOURISM_MANAGEMENT',
      'FACULTY_OF_ALLIED_HEALTH_SCIENCES',
      'FACULTY_OF_AGRICULTURAL_SCIENCES',
      'FACULTY_OF_APPLIED_AND_BASIC_SCIENCES',
      'FACULTY_OF_DESIGN',
      'FACULTY_OF_MASS_COMMUNICATIONS_AND_MEDIA_TECHNOLOGY',
      'FACULTY_OF_BEHAVIOURAL_SCIENCES',
      'FACULTY_OF_LAW',
      'FACULTY_OF_EDUCATION',
      'FACULTY_OF_DENTAL_SCIENCES',
      'FACULTY_OF_NATUROPATHY_AND_YOGIC_SCIENCES',
      'FACULTY_OF_INDIAN_MEDICAL_SCIENCES',
      'FACULTY_OF_NURSING',
      'FACULTY_OF_PHARMACY',
      'FACULTY_OF_PHYSIOTHERAPY',
      'FACULTY_OF_MEDICAL_HEALTH_SCIENCES',
      'FACULTY_OF_ENGINEERING_TECHNOLOGY',
      'FACULTY_OF_HUMANITIES_SOCIAL_SCIENCES_AND_LIBERAL_ARTS']
    loop
      execute format('alter type %s add value if not exists %L',
                     v_type, v_label);
    end loop;
  end if;
exception when others then
  raise notice 'live repair2: enum value jodna chhoda: %', sqlerrm;
end $$;

begin;

-- ---------------------------------------------------------------------
-- 1. Signup type rok + faculty normalize (auth trigger ke andar).
-- ---------------------------------------------------------------------
create or replace function public.normalize_course_value(p_course text)
returns text
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v text := nullif(upper(btrim(coalesce(p_course, ''))), '');
  v_candidates text[];
  v_type regtype;
  v_label text;
begin
  if v is null then return null; end if;
  v := regexp_replace(v, '\s+', '_', 'g');
  v_candidates := array[v];
  -- App ke purane galat label -> asal enum label.
  v_candidates := v_candidates || case v
    when 'FACULTY_OF_COMMERCE_MANAGEMENT'
      then 'FACULTY_OF_COMMERCE_AND_MANAGEMENT'
    when 'FACULTY_OF_APPLIED_BASIC_SCIENCES'
      then 'FACULTY_OF_APPLIED_AND_BASIC_SCIENCES'
    when 'FACULTY_OF_HUMANITIES_LIBERAL_ARTS'
      then 'FACULTY_OF_HUMANITIES_SOCIAL_SCIENCES_AND_LIBERAL_ARTS'
    when 'FACULTY_OF_HOTEL_TOURISM_MANAGEMENT'
      then 'FACULTY_OF_HOTEL_AND_TOURISM_MANAGEMENT'
    when 'FACULTY_OF_MASS_COMMUNICATIONS_MEDIA'
      then 'FACULTY_OF_MASS_COMMUNICATIONS_AND_MEDIA_TECHNOLOGY'
    when 'FACULTY_OF_NATUROPATHY_YOGIC'
      then 'FACULTY_OF_NATUROPATHY_AND_YOGIC_SCIENCES'
    else v end;
  select a.atttypid::regtype into v_type
    from pg_attribute a
   where a.attrelid = 'public.profiles'::regclass
     and a.attname = 'course' and not a.attisdropped;
  if v_type is null or not exists (
    select 1 from pg_type t where t.oid = v_type::oid and t.typtype = 'e'
  ) then
    return v_candidates[2];
  end if;
  foreach v_label in array v_candidates loop
    if exists (select 1 from pg_enum e
                where e.enumtypid = v_type::oid
                  and e.enumlabel = v_label) then
      return v_label;
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.normalize_course_value(text)
  from public, anon, authenticated;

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
  v_name text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), 'User');
  v_username text := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'username'), ''),
                              'u_' || substr(new.id::text, 1, 8));
  v_course text := public.normalize_course_value(
                     new.raw_user_meta_data ->> 'course');
begin
  -- ADMIN signup se kabhi nahi; baaki teen role chalenge.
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

  begin
    insert into public.profiles (
      id, email, name, username, type,
      registration_number, phone_number, course, date_of_birth)
    values (new.id, new.email, v_name, v_username,
            v_type::text::public.type_of_user,
            v_reg, v_phone, v_course, v_dob)
    on conflict (id) do update set
      name = excluded.name,
      username = excluded.username,
      type = case when public.profiles.type::text = 'ADMIN'
                  then public.profiles.type else excluded.type end,
      registration_number = coalesce(excluded.registration_number,
                                     public.profiles.registration_number),
      phone_number = coalesce(excluded.phone_number,
                              public.profiles.phone_number),
      course = coalesce(excluded.course, public.profiles.course),
      date_of_birth = coalesce(excluded.date_of_birth,
                               public.profiles.date_of_birth);
    return new;
  exception when others then null;
  end;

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
    return new;
  exception when others then null;
  end;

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
    return new;
  exception when others then null;
  end;

  begin
    insert into public.profiles (id, email, name, username, type)
    values (new.id, new.email, v_name,
            'u_' || substr(new.id::text, 1, 12),
            v_type::text::public.type_of_user)
    on conflict (id) do update set name = excluded.name;
  exception when others then null;
  end;

  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role guard: ADMIN insert sirf maujooda admin kar sakta hai (signup
-- trigger ke andar auth.uid() null hota hai, isliye wahan bhi rok hai).
-- Khud ka role STUDENT/PEER/EXPERT ke beech badalna chalega. Admin
-- banana SQL editor se hoga: pehle normal signup, phir
-- update public.profiles set type = 'ADMIN' where email = '...';
create or replace function public.guard_profile_type()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.type::text = 'ADMIN' and not public.is_admin() then
      new.type := 'STUDENT';
    elsif new.type::text not in ('STUDENT', 'PEER', 'EXPERT', 'ADMIN') then
      new.type := 'STUDENT';
    end if;
    return new;
  end if;
  if new.type::text is distinct from old.type::text then
    if auth.uid() is null then
      return new;
    end if;
    if public.is_admin() and auth.uid() <> old.id then
      return new;
    end if;
    if auth.uid() = old.id
       and old.type::text in ('STUDENT', 'PEER', 'EXPERT')
       and new.type::text in ('STUDENT', 'PEER', 'EXPERT') then
      return new;
    end if;
    raise exception 'Only an admin can change user roles';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_type() from public, anon, authenticated;

drop trigger if exists guard_profile_type on public.profiles;
create trigger guard_profile_type
  before insert or update of type on public.profiles
  for each row execute function public.guard_profile_type();

-- Faculty default hatao (galat Commerce apne aap na aaye) aur signup
-- metadata se purani galat faculty theek karo.
do $$
begin
  alter table public.profiles alter column course drop default;
exception when others then null;
end $$;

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
      update public.profiles set course = r.meta_course where id = r.id;
    exception when others then null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. student_id blanket marammat.
-- ---------------------------------------------------------------------
-- 2a. Toote trigger hatao (jaane-pehchane sahi trigger chhod kar),
--     generated column aane se pehle.
do $$
declare trg record;
begin
  for trg in
    select t.tgname, c.relname as tablename
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid
     where n.nspname = 'public'
       and not t.tgisinternal
       and p.prosrc ~ '\y(new|old)\.student_id\y'
       and t.tgname not in (
         'sync_provider_slots_on_role', 'log_role_activity',
         'guard_profile_type', 'guard_profile_type_change',
         'profiles_privilege_guard', 'cleanup_after_profile_delete',
         'fill_book_request_student', 'fill_community_user_id',
         'handle_new_user', 'on_auth_user_created')
       and not exists (select 1 from information_schema.columns
                        where table_schema = 'public'
                          and table_name = c.relname
                          and column_name = 'student_id')
  loop
    execute format('drop trigger %I on public.%I', trg.tgname, trg.tablename);
    raise notice 'live repair2: toota trigger %.% hataya',
      trg.tablename, trg.tgname;
  end loop;
end $$;

-- 2b. Har owner table par student_id generated column: bacha hua koi
--     bhi purana policy/trigger/function reference chal jayega.
do $$
declare
  v_map jsonb := jsonb_build_object(
    'profiles', 'id',
    'mood_entries', 'user_id',
    'journal_entries', 'user_id',
    'gratitude_entries', 'user_id',
    'community_post', 'profile_id',
    'post_comment', 'profile_id',
    'help', 'sender_id',
    'messages', 'sender_id',
    'notifications', 'sender_id',
    'expert_schedule', 'expert_id',
    'student_schedule', 'peer_id',
    'push_tokens', 'user_id',
    'audit_log', 'actor_id'
  );
  v_table text;
  v_owner text;
begin
  for v_table, v_owner in select * from jsonb_each_text(v_map) loop
    begin
      if exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = v_table
                    and column_name = v_owner)
         and not exists (select 1 from information_schema.columns
                          where table_schema = 'public'
                            and table_name = v_table
                            and column_name = 'student_id') then
        execute format(
          'alter table public.%I add column student_id '
          'generated always as (%I) stored', v_table, v_owner);
        raise notice 'live repair2: %.student_id generated (%).',
          v_table, v_owner;
      end if;
    exception when others then
      raise notice 'live repair2: %.student_id nahi bana: %',
        v_table, sqlerrm;
    end;
  end loop;
end $$;

-- book_request.student_id asal column hai; na ho to jodo + bharo.
alter table public.book_request
  add column if not exists student_id uuid;
update public.book_request b
   set student_id = p.id
  from public.profiles p
 where b.student_id is null
   and b.student_registration_number is not null
   and p.registration_number = b.student_registration_number;

-- 2c. Policies mein qualified/unqualified student_id asal owner se
--     badlo (book_request samet, jahan purani marammat ruk gayi thi).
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
    -- Apni table ka unqualified student_id bhi owner se badlo, jab
    -- owner pata ho (generated column hai, par asal naam saaf hai).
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
      raise notice 'live repair2: policy %.% student_id theek',
        pol.tablename, pol.policyname;
    exception when others then
      raise notice 'live repair2: policy %.% nahi badli: %',
        pol.tablename, pol.policyname, sqlerrm;
      -- Policy gir gayi ho to wapas lao, access band na ho.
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

-- 2d. Functions mein qualified student_id reference theek karo
--     (policy helper type ke function yahi todte hain).
do $$
declare
  fn record;
  v_def text;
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
       and p.prosrc ~ '\y(profiles|mood_entries|journal_entries|'
                      'gratitude_entries|community_post|post_comment|'
                      'help|messages|notifications|expert_schedule|'
                      'student_schedule|push_tokens|audit_log)'
                      '\.student_id\y'
  loop
    begin
      v_def := pg_get_functiondef(fn.oid);
      for v_table, v_owner in select * from jsonb_each_text(v_map) loop
        v_def := regexp_replace(v_def,
          '\y' || v_table || '\.student_id\y',
          v_table || '.' || v_owner, 'g');
      end loop;
      execute v_def;
      raise notice 'live repair2: function % student_id theek', fn.proname;
    exception when others then
      raise notice 'live repair2: function % nahi badla: %',
        fn.proname, sqlerrm;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Booking status: check constraint dobara banao (enum upar joda).
-- ---------------------------------------------------------------------
do $$
declare con record;
begin
  for con in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.book_request'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.book_request drop constraint %I',
                   con.conname);
  end loop;
  alter table public.book_request
    add constraint book_request_status_check
    check (status::text in ('pending', 'approved', 'rejected',
                            'cancelled', 'canceled', 'complete',
                            'completed'));
exception when others then
  raise notice 'live repair2: booking status check nahi bana: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 4. Journal content/text sync.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public'
                and table_name = 'journal_entries'
                and column_name = 'content') then
    alter table public.journal_entries
      alter column content drop not null;
    alter table public.journal_entries
      alter column content set default '';
  else
    alter table public.journal_entries
      add column content text not null default '';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'journal_entries'
                    and column_name = 'text') then
    alter table public.journal_entries add column text text;
  end if;
exception when others then
  raise notice 'live repair2: journal column marammat chhodi: %', sqlerrm;
end $$;

update public.journal_entries
   set text = content
 where (text is null or text = '') and content is not null and content <> '';
update public.journal_entries
   set content = text
 where (content is null or content = '') and text is not null and text <> '';

create or replace function public.sync_journal_content()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.content := coalesce(nullif(new.text, ''), new.content, '');
  new.text := coalesce(nullif(new.text, ''), new.content);
  return new;
end;
$$;
revoke all on function public.sync_journal_content()
  from public, anon, authenticated;

drop trigger if exists sync_journal_content on public.journal_entries;
create trigger sync_journal_content
  before insert or update on public.journal_entries
  for each row execute function public.sync_journal_content();

commit;

-- Enum value isi run mein jude hon to 'cancelled' transaction ke baad
-- hi istemaal ho sakta hai, isliye ye hissa commit ke baad hai.
do $$
begin
  update public.book_request
     set status = 'cancelled'
   where status::text = 'canceled';
exception when others then
  raise notice 'live repair2: canceled normalize chhoda: %', sqlerrm;
end $$;
