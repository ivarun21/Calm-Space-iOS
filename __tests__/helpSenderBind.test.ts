import { readFileSync } from 'fs';
import { join } from 'path';

// Help sender binding: the trigger overwrites client-supplied
// sender_id/name/type from auth.uid() + the caller's profile, and
// forces them null for anonymous inserts. File-level check, like
// roleSlotSync.test.ts; the trigger itself runs in Postgres.
const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261216_help_sender_bind.sql'),
  'utf8',
);

describe('help sender bind migration', () => {
  it('is standalone and idempotent', () => {
    expect(sql).toContain('create table if not exists public.help');
    expect(sql).toContain('add column if not exists sender_id uuid');
    expect(sql).toContain('add column if not exists sender_name text');
    expect(sql).toContain('add column if not exists sender_type text');
    expect(sql).toContain('create or replace function public.bind_help_sender()');
    expect(sql).toContain('drop trigger if exists bind_help_sender on public.help');
  });

  it('binds sender to auth.uid() and the caller profile, before insert', () => {
    expect(sql).toContain('before insert on public.help');
    expect(sql).toContain('auth.uid()');
    expect(sql).toContain('new.sender_id := v_uid');
    expect(sql).toContain('from public.profiles p');
    expect(sql).toContain('where p.id = v_uid');
    expect(sql).toContain('new.sender_name := v_name');
    expect(sql).toContain('new.sender_type := v_type');
    expect(sql).toContain('security definer');
    expect(sql).toContain('set search_path = public, pg_temp');
  });

  it('forces anonymous senders to null instead of trusting the client', () => {
    expect(sql).toContain('if v_uid is null then');
    expect(sql).toContain('new.sender_id := null');
    expect(sql).toContain('new.sender_name := null');
    expect(sql).toContain('new.sender_type := null');
  });
});
