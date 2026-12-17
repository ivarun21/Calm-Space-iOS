import {
  isVerifiedAdminAccount,
  isAllowedAdminRoleChange,
  isConfirmedAdminRoleUpdate,
  normalizeAdminRequestStatus,
} from '@/lib/adminAccountSafety';

describe('admin identity and role change safeguards', () => {
  it('requires a matching authenticated ADMIN profile', () => {
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'ADMIN' })).toBe(true);
    expect(isVerifiedAdminAccount('a', 'b', { id: 'a', type: 'ADMIN' })).toBe(false);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'STUDENT' })).toBe(false);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'b', type: 'ADMIN' })).toBe(false);
    expect(isVerifiedAdminAccount(null, null, { id: 'a', type: 'ADMIN' })).toBe(false);
  });
  it('rejects self-demotion and invalid target roles', () => {
    expect(isAllowedAdminRoleChange('a', 'b', 'PEER')).toBe(true);
    expect(isAllowedAdminRoleChange('a', 'b', 'EXPERT')).toBe(true);
    expect(isAllowedAdminRoleChange('a', 'b', 'ADMIN')).toBe(false);
    expect(isAllowedAdminRoleChange('a', 'a', 'STUDENT')).toBe(false);
    expect(isAllowedAdminRoleChange('a', 'b', 'SUPERUSER')).toBe(false);
    expect(isAllowedAdminRoleChange(null, 'b', 'STUDENT')).toBe(false);
  });
  it('does not claim success without the updated role row', () => {
    expect(isConfirmedAdminRoleUpdate({ id: 'b', type: 'EXPERT' }, 'b', 'EXPERT')).toBe(true);
    expect(isConfirmedAdminRoleUpdate(null, 'b', 'EXPERT')).toBe(false);
    expect(isConfirmedAdminRoleUpdate({ id: 'c', type: 'EXPERT' }, 'b', 'EXPERT')).toBe(false);
    expect(isConfirmedAdminRoleUpdate({ id: 'b', type: 'STUDENT' }, 'b', 'EXPERT')).toBe(false);
  });
});

describe('admin request status badge', () => {
  it('only shows a real status from the profile row', () => {
    expect(normalizeAdminRequestStatus('approved')).toBe('approved');
    expect(normalizeAdminRequestStatus(' Pending ')).toBe('pending');
    expect(normalizeAdminRequestStatus('rejected')).toBe('rejected');
    // No fabricated APPROVED badge when the row has no status.
    expect(normalizeAdminRequestStatus(undefined)).toBeNull();
    expect(normalizeAdminRequestStatus(null)).toBeNull();
    expect(normalizeAdminRequestStatus('active')).toBeNull();
  });
});
