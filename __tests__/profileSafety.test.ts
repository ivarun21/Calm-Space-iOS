import {
  isAuthenticatedProfileOwner,
  isConfirmedProfileDetailsUpdate,
} from '@/lib/profileSafety';

describe('profile edit safeguards', () => {
  it('permits only the authenticated account to edit its profile', () => {
    expect(isAuthenticatedProfileOwner('user-a', 'user-a')).toBe(true);
    expect(isAuthenticatedProfileOwner('user-a', 'user-b')).toBe(false);
    expect(isAuthenticatedProfileOwner('user-a', undefined)).toBe(false);
    expect(isAuthenticatedProfileOwner('', '')).toBe(false);
  });

  it('requires a matching saved row before reporting profile edit success', () => {
    const requested = { id: 'a', username: 'new_username', name: 'New Name' };
    expect(isConfirmedProfileDetailsUpdate({ ...requested }, requested)).toBe(true);
    expect(isConfirmedProfileDetailsUpdate(null, requested)).toBe(false);
    expect(isConfirmedProfileDetailsUpdate({ ...requested, id: 'b' }, requested)).toBe(false);
    expect(isConfirmedProfileDetailsUpdate({ ...requested, name: 'Old Name' }, requested)).toBe(false);
    expect(isConfirmedProfileDetailsUpdate({ ...requested, username: 'old_username' }, requested)).toBe(false);
  });
});
