import { readFileSync } from 'fs';
import { join } from 'path';

// Supabase warnings cleanup: zaroori RPC chalte rahein, trigger
// functions band hon, form table sirf admin padhe.
const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261215_supabase_warnings_cleanup.sql'),
  'utf8',
);

describe('supabase warnings cleanup migration', () => {
  it('keeps essential RPCs executable', () => {
    for (const fn of ['get_login_email', 'check_phone_exists', 'delete_my_account', 'book_session_as_student']) {
      expect(sql).toContain(`'${fn}'`);
    }
    expect(sql).toContain('grant execute on function %s to anon, authenticated');
    expect(sql).toContain('grant execute on function %s to authenticated');
  });

  it('revokes execute from everyone else and pins search_path', () => {
    expect(sql).toContain('revoke all on function %s from anon, authenticated');
    expect(sql).toContain('set search_path = public, pg_temp');
  });

  it('form tables are admin-read only, insert stays open', () => {
    for (const t of ['contact_submissions', 'event_registrations', 'newsletter_subscriptions']) {
      expect(sql).toContain(`'${t}'`);
    }
    expect(sql).toContain('using (public.is_admin())');
    expect(sql).not.toContain('using (true)');
    expect(sql).not.toContain('with check (true)');
  });

  it('stops public bucket listing and rewrites auth.uid() for performance', () => {
    expect(sql).toContain("qual like '%library_pdfs%'");
    expect(sql).toContain("replace(pol.qual, 'auth.uid()', '(select auth.uid())')");
  });
});
