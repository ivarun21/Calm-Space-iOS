import { readFileSync } from 'fs';
import { join } from 'path';
import {
  canRemoveAuthenticator, removeUserAuthenticator,
} from '@/lib/adminAuthenticatorReset';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('admin authenticator reset', () => {
  it('allows admin to remove another user authenticator only', () => {
    expect(canRemoveAuthenticator('admin1', { id: 'u1', type: 'STUDENT' })).toBe(true);
    expect(canRemoveAuthenticator('admin1', { id: 'u2', type: 'EXPERT' })).toBe(true);
    expect(canRemoveAuthenticator('admin1', { id: 'u3', type: 'PEER' })).toBe(true);
    // Apna khud ka nahi, admin account ka nahi.
    expect(canRemoveAuthenticator('admin1', { id: 'admin1', type: 'ADMIN' })).toBe(false);
    expect(canRemoveAuthenticator('admin1', { id: 'admin1', type: 'STUDENT' })).toBe(false);
    expect(canRemoveAuthenticator('admin1', { id: 'u4', type: 'ADMIN' })).toBe(false);
    expect(canRemoveAuthenticator('admin1', { id: 'u5', type: 'admin' })).toBe(false);
    expect(canRemoveAuthenticator(null, { id: 'u1', type: 'STUDENT' })).toBe(false);
    expect(canRemoveAuthenticator('admin1', null)).toBe(false);
  });

  it('calls the RPC and reports how many factors were removed', async () => {
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push([name, args]);
        return { data: 1, error: null };
      },
    };
    await expect(
      removeUserAuthenticator('admin1', { id: 'u1', type: 'STUDENT' }, client),
    ).resolves.toEqual({ ok: true, removedCount: 1 });
    expect(calls).toEqual([
      ['admin_remove_user_authenticator', { target_user_id: 'u1' }],
    ]);
  });

  it('never shows raw errors when the RPC is missing or fails', async () => {
    const missing = {
      rpc: async () => ({ data: null, error: { message: 'function not found PGRST202' } }),
    };
    const result = await removeUserAuthenticator(
      'admin1', { id: 'u1', type: 'STUDENT' }, missing,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).not.toMatch(/PGRST|function|rpc/i);
    }
    const throwing = { rpc: async () => { throw new Error('network'); } };
    await expect(
      removeUserAuthenticator('admin1', { id: 'u1', type: 'STUDENT' }, throwing),
    ).resolves.toMatchObject({ ok: false });
  });

  it('migration is admin-only, blocks self and the admin account', () => {
    const sql = read('supabase/migrations/20261216_admin_remove_authenticator.sql');
    expect(sql).toContain('security definer');
    expect(sql).toContain('delete from auth.mfa_factors');
    expect(sql).toContain("caller_type is distinct from 'ADMIN'");
    expect(sql).toContain('target_user_id = caller_id');
    expect(sql).toContain("target_type = 'ADMIN'");
    expect(sql).toContain('calmspaces.admin@sgtuniversity.org');
    expect(sql).toContain('revoke all');
    expect(sql).toContain('to authenticated');
  });

  it('button sits on the user card with a confirm before removing', () => {
    const card = read('components/admin/AdminUserCard.tsx');
    expect(card).toContain('Remove Authenticator');
    expect(card).toContain("hasAuthenticator && user.type !== 'ADMIN'");
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("'Remove authenticator?'");
    expect(home).toContain('removeUserAuthenticator(adminId, user)');
    expect(home).toContain('onRemoveAuthenticatorPress={handleRemoveAuthenticator}');
  });
});

describe('admin help sender details popup', () => {
  it('help list loads sender id and photo, tap opens details + message', () => {
    const screen = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(screen).toContain('sender_id, sender_type, sender_name');
    expect(screen).toContain('profile_picture_index');
    expect(screen).toContain('openHelpSender(messageObj)');
    expect(screen).toContain('<AuthorProfilePopup');
    expect(screen).toContain('fetchAuthorDetails(sender.id)');
    expect(screen).toContain("pathname: '/admin/chat'");
    expect(screen).toContain('participantId: sender.id');
    // Anonymous help (no sender) keeps the plain icon, no popup.
    expect(screen).toContain('messageObj.sender_id ? (');
  });
});
