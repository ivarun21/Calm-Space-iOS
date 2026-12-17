import { readFileSync } from 'fs';
import { join } from 'path';

// Warnings zero attempt: policy merge OR se, purge/purana booking
// overload band, zaroori RPC khule.
const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261215_warnings_zero_attempt.sql'),
  'utf8',
);
const activityLogs = readFileSync(
  join(__dirname, '..', 'components', 'admin', 'ActivityLogs.tsx'),
  'utf8',
);

describe('warnings zero attempt migration', () => {
  it('merges only same table/cmd/roles permissive policies with OR', () => {
    expect(sql).toContain("permissive = 'PERMISSIVE'");
    expect(sql).toContain("cmd in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')");
    expect(sql).toContain('group by schemaname, tablename, cmd, roles');
    expect(sql).toContain("' or '");
  });

  it('revokes purge and the old booking overload only', () => {
    expect(sql).toContain("p.proname = 'purge_old_activity_logs'");
    expect(sql).toContain("'p_session_type' = any (p.proargnames)");
    expect(sql).not.toContain("p.proname = 'delete_my_account'");
    expect(sql).not.toContain("p.proname = 'get_login_email'");
  });

  it('client no longer calls the purge RPC', () => {
    expect(activityLogs).not.toContain('purge_old_activity_logs');
  });
});
