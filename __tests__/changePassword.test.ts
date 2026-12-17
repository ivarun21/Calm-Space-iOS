import { changePasswordWithCurrent } from '../lib/changePassword';
import { moodEntryDateKey } from '../lib/moodSafety';
import { friendlyErrorMessage } from '../lib/userError';

function fakeAuth(overrides: Record<string, unknown> = {}) {
  const calls: unknown[] = [];
  return {
    calls,
    getSession: async () => ({ data: { session: { expires_at: 9999999999 } }, error: null }),
    refreshSession: async () => ({ data: { session: {} }, error: null }),
    updateUser: async (attrs: unknown) => { calls.push(attrs); return { data: {}, error: null }; },
    ...overrides,
  } as never;
}

describe('changePasswordWithCurrent', () => {
  it('passes current_password to updateUser and never re-signs-in', async () => {
    const auth = fakeAuth() as unknown as { calls: unknown[] };
    const { error } = await changePasswordWithCurrent(auth as never, 'old-pass', 'new-pass');
    expect(error).toBeNull();
    expect(auth.calls).toEqual([{ password: 'new-pass', current_password: 'old-pass' }]);
  });

  it('refreshes an expired session before updating', async () => {
    let refreshed = false;
    const auth = fakeAuth({
      getSession: async () => ({ data: { session: { expires_at: 1 } }, error: null }),
      refreshSession: async () => { refreshed = true; return { data: { session: {} }, error: null }; },
    });
    const { error } = await changePasswordWithCurrent(auth, 'old-pass', 'new-pass', 100);
    expect(refreshed).toBe(true);
    expect(error).toBeNull();
  });

  it('reports session expired only when refresh also fails', async () => {
    const auth = fakeAuth({
      getSession: async () => ({ data: { session: null }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: { message: 'refresh token invalid', status: 401 } }),
    });
    const { error } = await changePasswordWithCurrent(auth, 'old-pass', 'new-pass');
    expect(friendlyErrorMessage(error)).toContain('session has expired');
  });
});

describe('password error wording', () => {
  it('wrong current password is not called an expired session', () => {
    expect(friendlyErrorMessage({ message: 'Current password is incorrect', status: 401 }))
      .toBe('The current password is incorrect.');
    expect(friendlyErrorMessage({ code: 'insufficient_aal', status: 403 }))
      .toContain('authenticator');
  });
});

describe('moodEntryDateKey', () => {
  it('normalises plain dates and timestamps to the same key', () => {
    expect(moodEntryDateKey('2026-12-15')).toBe('2026-12-15');
    expect(moodEntryDateKey('2026-12-15T00:00:00+00:00')).toBe('2026-12-15');
    expect(moodEntryDateKey('garbage')).toBe('');
    expect(moodEntryDateKey(null)).toBe('');
  });
});
