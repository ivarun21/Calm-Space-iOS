import { resolveSupabaseConfig } from '@/src/services/supabase/config';

function fakeJwt(role: string): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ role })}.signature`;
}

const FALLBACK_URL = 'https://example.supabase.co';
const FALLBACK_KEY = fakeJwt('anon');

describe('Supabase client configuration guard', () => {
  it('accepts HTTPS URL with anon key and prefers env values', () => {
    expect(
      resolveSupabaseConfig('https://env.supabase.co/', fakeJwt('anon'), FALLBACK_URL, FALLBACK_KEY),
    ).toEqual({ url: 'https://env.supabase.co', anonKey: fakeJwt('anon') });
  });

  it('falls back when env values are blank', () => {
    expect(resolveSupabaseConfig('  ', undefined, FALLBACK_URL, FALLBACK_KEY)).toEqual({
      url: FALLBACK_URL,
      anonKey: FALLBACK_KEY,
    });
  });

  it('rejects non-HTTPS URLs', () => {
    expect(() =>
      resolveSupabaseConfig('http://env.supabase.co', fakeJwt('anon'), FALLBACK_URL, FALLBACK_KEY),
    ).toThrow(/HTTPS/);
  });

  it('rejects a service_role key in the mobile app', () => {
    expect(() =>
      resolveSupabaseConfig(undefined, fakeJwt('service_role'), FALLBACK_URL, FALLBACK_KEY),
    ).toThrow(/service_role/);
  });

  it('rejects sb_secret_ keys in the mobile app', () => {
    expect(() =>
      resolveSupabaseConfig(undefined, 'sb_secret_example', FALLBACK_URL, FALLBACK_KEY),
    ).toThrow(/secret/);
    expect(() =>
      resolveSupabaseConfig(undefined, undefined, FALLBACK_URL, 'sb_secret_example'),
    ).toThrow(/secret/);
  });

  it('accepts non-JWT publishable keys', () => {
    expect(
      resolveSupabaseConfig(undefined, 'sb_publishable_example', FALLBACK_URL, FALLBACK_KEY).anonKey,
    ).toBe('sb_publishable_example');
  });

  it('rejects missing configuration', () => {
    expect(() => resolveSupabaseConfig(undefined, undefined, '', '')).toThrow(/missing/);
  });
});
