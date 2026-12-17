import { readFileSync } from 'fs';
import { join } from 'path';

// Delete v3: aadha delete kabhi na ho — asal galti par rollback,
// dashboard delete par bhi dusri taraf saaf, orphan profile saaf.
const sql = readFileSync(
  join(__dirname, '..', 'supabase', 'migrations', '20261216_delete_my_account_v3.sql'),
  'utf8',
);

describe('delete account v3 migration', () => {
  it('only skips missing tables/columns, real failures abort', () => {
    expect(sql).toContain('when undefined_table or undefined_column then null');
    expect(sql).toContain("raise exception 'DELETE_CLEANUP_FAILED");
    expect(sql).not.toContain('exception when others then null;\n    end;\n  end loop;');
  });

  it('verifies profile and auth user are both gone', () => {
    expect(sql).toContain("raise exception 'DELETE_NOT_COMPLETE'");
    expect(sql).toContain('delete from public.profiles where id = v_uid');
    expect(sql).toContain('delete from auth.users where id = v_uid');
  });

  it('cleans the other side on dashboard deletes both ways', () => {
    expect(sql).toContain('after delete on auth.users');
    expect(sql).toContain('after delete on public.profiles');
    expect(sql).toContain('cleanup_user_rows(old.id');
  });

  it('removes pre-existing orphan profiles, never live accounts', () => {
    expect(sql).toContain('not exists (select 1 from auth.users u where u.id = pr.id)');
  });

  it('keeps the RPC own-account only', () => {
    expect(sql).toContain('v_uid uuid := auth.uid()');
    expect(sql).toContain('grant execute on function public.delete_my_account() to authenticated');
    expect(sql).toContain('revoke all on function public.cleanup_user_rows(uuid, numeric, text)');
  });
});
