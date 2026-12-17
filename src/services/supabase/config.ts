// Supabase config check: HTTPS + anon key only. Refuse to start if a
// service_role key is configured by mistake (it bypasses RLS).

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function jwtRole(key: string): string | null {
  const parts = key.split('.');
  if (parts.length !== 3) return null; // e.g. sb_publishable_ keys
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const decoded =
      typeof globalThis.atob === 'function'
        ? globalThis.atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(decoded) as { role?: unknown };
    return typeof claims.role === 'string' ? claims.role : null;
  } catch {
    return null;
  }
}

export function resolveSupabaseConfig(
  envUrl: string | undefined,
  envKey: string | undefined,
  fallbackUrl: string,
  fallbackKey: string,
): SupabaseConfig {
  const url = envUrl?.trim() || fallbackUrl;
  const anonKey = envKey?.trim() || fallbackKey;

  if (!url || !anonKey) {
    throw new Error(
      'Supabase configuration missing. Set EXPO_PUBLIC_SUPABASE_URL and ' +
        'EXPO_PUBLIC_SUPABASE_ANON_KEY in your local .env file, then restart Expo.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Supabase configuration invalid: EXPO_PUBLIC_SUPABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Supabase configuration invalid: the Supabase URL must use HTTPS.');
  }

  // Reject both privileged key formats: legacy service_role JWTs and
  // the newer sb_secret_ keys. sb_publishable_ keys are fine.
  if (jwtRole(anonKey) === 'service_role' || anonKey.startsWith('sb_secret_')) {
    throw new Error(
      'Supabase configuration invalid: a service_role/secret key must never be used in the mobile app. ' +
        'Use the public anon/publishable key and protect data with RLS.',
    );
  }

  return { url: parsed.origin, anonKey };
}
