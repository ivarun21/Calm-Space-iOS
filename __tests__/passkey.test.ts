import { passkeyReadiness, registerPasskey, signInWithPasskey } from '@/lib/passkey';

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: {} }, // current supabase-js: no passkey API yet
}));

const fullApi = { registerPasskey: jest.fn(), signInWithPasskey: jest.fn() };

describe('passkey readiness', () => {
  it('is unavailable with the current client, no native module, no domain', () => {
    const result = passkeyReadiness({
      authApi: {}, nativeWebAuthn: false, relyingPartyId: undefined,
    });
    expect(result.available).toBe(false);
    expect(result.missing).toEqual([
      'supabase-js-passkey-api', 'native-webauthn-module', 'relying-party-domain',
    ]);
  });

  it('is available only when every piece exists', () => {
    expect(passkeyReadiness({
      authApi: fullApi, nativeWebAuthn: true,
      relyingPartyId: 'calmspace.example.ac.in',
    })).toEqual({ available: true, missing: [] });
  });

  it('rejects a relying-party value that is not a bare domain', () => {
    for (const rpId of ['https://example.ac.in', 'example.ac.in/path', 'localhost', '']) {
      const result = passkeyReadiness({
        authApi: fullApi, nativeWebAuthn: true, relyingPartyId: rpId,
      });
      expect(result.available).toBe(false);
      expect(result.missing).toContain('relying-party-domain');
    }
  });

  it('entry points fail soft instead of throwing while unavailable', async () => {
    await expect(registerPasskey()).resolves.toMatchObject({ ok: false });
    await expect(signInWithPasskey()).resolves.toMatchObject({ ok: false });
  });
});
