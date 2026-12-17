import {
  areaForProfileType,
  decideNavigationGuard,
  protectedAreaForSegments,
} from '@/lib/navigationGuard';

describe('navigation guard', () => {
  it('maps profile types to their only area', () => {
    expect(areaForProfileType('STUDENT')).toBe('student');
    expect(areaForProfileType('PEER')).toBe('student');
    expect(areaForProfileType('EXPERT')).toBe('expert');
    expect(areaForProfileType('ADMIN')).toBe('admin');
    expect(areaForProfileType('')).toBeNull();
    expect(areaForProfileType(null)).toBeNull();
    expect(areaForProfileType(undefined)).toBeNull();
  });

  it('treats login/register/reset and legal routes as public', () => {
    expect(protectedAreaForSegments(['(public)'])).toBeNull();
    expect(protectedAreaForSegments(['(public)', 'student-register'])).toBeNull();
    expect(protectedAreaForSegments(['(public)', 'reset-password'])).toBeNull();
    expect(protectedAreaForSegments(['(public)', 'settings', 'privacy'])).toBeNull();
    expect(protectedAreaForSegments(['student', '(home)', 'student-home'])).toBe('student');
    expect(protectedAreaForSegments(['expert', '(home)', 'expert-home'])).toBe('expert');
    expect(protectedAreaForSegments(['admin', '(dashboard)', 'admin-home'])).toBe('admin');
  });

  const base = {
    sessionLoading: false,
    hasSession: true,
    profileType: 'STUDENT' as string | null | undefined,
    roleFetchFailed: false,
  };

  it('allows public routes regardless of session or role', () => {
    expect(decideNavigationGuard({ ...base, segments: ['(public)', 'reset-password'], hasSession: false, profileType: undefined }))
      .toEqual({ action: 'allow' });
    expect(decideNavigationGuard({ ...base, segments: ['(public)'], profileType: 'ADMIN' }))
      .toEqual({ action: 'allow' });
  });

  it('redirects logged-out users from protected areas to login', () => {
    expect(decideNavigationGuard({
      ...base,
      segments: ['admin', '(dashboard)', 'admin-home'],
      hasSession: false,
      profileType: undefined,
    })).toEqual({ action: 'redirect-login' });
  });

  it('redirects role mismatches to login instead of guessing an area', () => {
    expect(decideNavigationGuard({ ...base, segments: ['admin', '(dashboard)', 'admin-home'] }))
      .toEqual({ action: 'redirect-login' });
    expect(decideNavigationGuard({ ...base, segments: ['student', '(home)', 'student-home'], profileType: null }))
      .toEqual({ action: 'redirect-login' });
    expect(decideNavigationGuard({ ...base, segments: ['expert', '(home)', 'expert-home'], profileType: 'EXPERT' }))
      .toEqual({ action: 'allow' });
  });

  it('waits while session/role resolve and surfaces role fetch failure', () => {
    const segments = ['student', '(home)', 'student-home'];
    expect(decideNavigationGuard({ ...base, segments, sessionLoading: true }))
      .toEqual({ action: 'wait' });
    expect(decideNavigationGuard({ ...base, segments, profileType: undefined }))
      .toEqual({ action: 'wait' });
    expect(decideNavigationGuard({ ...base, segments, profileType: undefined, roleFetchFailed: true }))
      .toEqual({ action: 'role-error' });
  });
});
