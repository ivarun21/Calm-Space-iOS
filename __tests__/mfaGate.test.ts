// MFA disable ordering, gate fail-closed decision, login-redirect dedupe.
import { decideMfaGate, disableMfa, startMfaEnrollment } from '@/lib/mfa';
import { loginRedirectWaitMs, LOGIN_REDIRECT_DEDUPE_MS } from '@/lib/navigationGuard';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/supabase', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      mfa: {
        listFactors: jest.fn(),
        getAuthenticatorAssuranceLevel: jest.fn(),
        enroll: jest.fn(),
        unenroll: jest.fn(),
        challengeAndVerify: jest.fn(),
      },
    },
  },
}));

const auth = supabase.auth as unknown as {
  signInWithPassword: jest.Mock;
  mfa: Record<string, jest.Mock>;
};

const disableInput = {
  email: ' User@Example.com ',
  password: 'secret-pass',
  factorId: 'factor-1',
  code: '123456',
};

beforeEach(() => {
  jest.clearAllMocks();
  auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
  auth.mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
  auth.mfa.unenroll.mockResolvedValue({ data: {}, error: null });
});

describe('disableMfa', () => {
  it('verifies password, then fresh OTP (back to aal2), then unenrolls', async () => {
    const order: string[] = [];
    auth.signInWithPassword.mockImplementation(async () => { order.push('password'); return { data: {}, error: null }; });
    auth.mfa.challengeAndVerify.mockImplementation(async () => { order.push('otp'); return { data: {}, error: null }; });
    auth.mfa.unenroll.mockImplementation(async () => { order.push('unenroll'); return { data: {}, error: null }; });

    await expect(disableMfa(disableInput)).resolves.toEqual({ ok: true });
    expect(order).toEqual(['password', 'otp', 'unenroll']);
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'user@example.com', password: 'secret-pass',
    });
    expect(auth.mfa.challengeAndVerify).toHaveBeenCalledWith({
      factorId: 'factor-1', code: '123456',
    });
    expect(auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'factor-1' });
  });

  it('rejects a malformed code before any sign-in, so the session is never downgraded', async () => {
    const result = await disableMfa({ ...disableInput, code: '12a45' });
    expect(result.ok).toBe(false);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
  });

  it('does not challenge or unenroll when the password is wrong', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: {}, error: { message: 'invalid' } });
    const result = await disableMfa(disableInput);
    expect(result).toEqual({ ok: false, error: 'Password did not match.' });
    expect(auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
  });

  it('does not unenroll when the fresh code is wrong', async () => {
    auth.mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: { message: 'invalid code' } });
    const result = await disableMfa(disableInput);
    expect(result.ok).toBe(false);
    expect(auth.mfa.unenroll).not.toHaveBeenCalled();
  });
});

describe('startMfaEnrollment', () => {
  it('refuses to enroll when factor status cannot be loaded', async () => {
    auth.mfa.listFactors.mockResolvedValue({ data: null, error: { message: 'down' } });
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null,
    });
    const result = await startMfaEnrollment();
    expect(result.ok).toBe(false);
    expect(auth.mfa.enroll).not.toHaveBeenCalled();
  });
});

describe('decideMfaGate', () => {
  const verified = [{ id: 'factor-1', friendlyName: null, status: 'verified' as const, createdAt: null }];

  it('fails closed on a status-check error instead of silently passing', () => {
    expect(decideMfaGate({ factors: [], needsChallenge: false, error: 'could not load' }))
      .toEqual({ status: 'error' });
  });

  it('challenges aal1 sessions with a verified factor', () => {
    expect(decideMfaGate({ factors: verified, needsChallenge: true, error: null }))
      .toEqual({ status: 'challenge', factorId: 'factor-1' });
  });

  it('treats needs-challenge with no verified factor as an error, not a pass', () => {
    expect(decideMfaGate({ factors: [], needsChallenge: true, error: null }))
      .toEqual({ status: 'error' });
  });

  it('clears when no challenge is needed', () => {
    expect(decideMfaGate({ factors: verified, needsChallenge: false, error: null }))
      .toEqual({ status: 'clear' });
    expect(decideMfaGate({ factors: [], needsChallenge: false, error: null }))
      .toEqual({ status: 'clear' });
  });
});

describe('loginRedirectWaitMs', () => {
  it('redirects immediately for a new route+user', () => {
    expect(loginRedirectWaitMs(null, 'student:u1', 1000)).toBe(0);
    expect(loginRedirectWaitMs({ key: 'admin:u1', at: 1000 }, 'student:u1', 1000)).toBe(0);
  });

  it('dedupes the same redirect only inside the window, then allows it again', () => {
    const last = { key: 'student:u1', at: 1000 };
    expect(loginRedirectWaitMs(last, 'student:u1', 1000)).toBe(LOGIN_REDIRECT_DEDUPE_MS);
    expect(loginRedirectWaitMs(last, 'student:u1', 1000 + LOGIN_REDIRECT_DEDUPE_MS - 1)).toBe(1);
    // After the window the same route redirects again: no stuck loader.
    expect(loginRedirectWaitMs(last, 'student:u1', 1000 + LOGIN_REDIRECT_DEDUPE_MS)).toBe(0);
    expect(loginRedirectWaitMs(last, 'student:u1', 1000 + 60_000)).toBe(0);
  });
});
