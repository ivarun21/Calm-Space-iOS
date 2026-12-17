// Passkey sign-in (WebAuthn) — readiness check and safe entry points.
//
// Supabase side: Authentication -> Passkeys is enabled for this project
// (beta). That alone does not make passkeys work in this app. A real
// passkey ceremony on Android additionally needs ALL of:
//   1. A relying-party domain the university controls (for example
//      calmspace.sgtuniversity.ac.in) set as the RP ID in Supabase,
//      with /.well-known/assetlinks.json published on that domain
//      linking it to com.calmspace.helpdeskapp and the release signing
//      certificate fingerprint.
//   2. The Android origin (android:apk-key-hash:<hash of the signing
//      certificate>) added to the allowed origins in Supabase.
//   3. @supabase/supabase-js upgraded to a version with the passkey API
//      (2.105+) and the client created with
//      auth: { experimental: { passkey: true } }.
//   4. A native WebAuthn module in the app (Android Credential Manager
//      has no React Native/Expo built-in), then a fresh prebuild
//      (never --clean) and a new signed build.
//
// Until every piece exists, isPasskeyAvailable() stays false, the login
// screen shows no passkey button, and Settings explains the status in
// plain words. Nothing here can break password or authenticator login.

import { supabase } from './supabase';

export type PasskeyReadiness = {
  /** True only when a ceremony could actually run on this device. */
  available: boolean;
  /** Machine-readable reasons, for tests and logs. Never shown raw. */
  missing: readonly string[];
};

type PasskeyAuthApi = {
  registerPasskey?: unknown;
  signInWithPasskey?: unknown;
  passkey?: { list?: unknown };
};

/**
 * Pure readiness decision, testable without a device. `nativeWebAuthn`
 * is whether the platform can run a WebAuthn ceremony (browser
 * navigator.credentials, or a native module once one is added).
 */
export function passkeyReadiness(input: {
  authApi: PasskeyAuthApi | null | undefined;
  nativeWebAuthn: boolean;
  relyingPartyId: string | null | undefined;
}): PasskeyReadiness {
  const missing: string[] = [];
  if (typeof input.authApi?.registerPasskey !== 'function' ||
      typeof input.authApi?.signInWithPasskey !== 'function') {
    missing.push('supabase-js-passkey-api');
  }
  if (!input.nativeWebAuthn) missing.push('native-webauthn-module');
  const rpId = (input.relyingPartyId ?? '').trim();
  // An RP ID must be a bare domain: no scheme, port, path or spaces.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(rpId)) missing.push('relying-party-domain');
  return { available: missing.length === 0, missing };
}

function hasNativeWebAuthn(): boolean {
  const nav = (globalThis as { navigator?: { credentials?: unknown } }).navigator;
  return typeof nav?.credentials === 'object' && nav.credentials !== null;
}

export function getPasskeyReadiness(): PasskeyReadiness {
  return passkeyReadiness({
    authApi: supabase.auth as PasskeyAuthApi,
    nativeWebAuthn: hasNativeWebAuthn(),
    relyingPartyId: process.env.EXPO_PUBLIC_PASSKEY_RP_ID,
  });
}

export function isPasskeyAvailable(): boolean {
  return getPasskeyReadiness().available;
}

const NOT_READY =
  'Passkey sign-in is not available in the app yet. Please sign in with your password.';

/** Register a passkey for the signed-in user, when the platform allows. */
export async function registerPasskey(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  if (!isPasskeyAvailable()) return { ok: false, error: NOT_READY };
  try {
    const auth = supabase.auth as unknown as {
      registerPasskey: () => Promise<{ error: unknown }>;
    };
    const { error } = await auth.registerPasskey();
    if (error) return { ok: false, error: 'Passkey could not be created. Please try again.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Passkey could not be created. Please try again.' };
  }
}

/** Sign in with a passkey (discoverable credential, no email needed). */
export async function signInWithPasskey(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  if (!isPasskeyAvailable()) return { ok: false, error: NOT_READY };
  try {
    const auth = supabase.auth as unknown as {
      signInWithPasskey: () => Promise<{ error: unknown }>;
    };
    const { error } = await auth.signInWithPasskey();
    if (error) return { ok: false, error: 'Passkey sign-in did not work. Please use your password.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Passkey sign-in did not work. Please use your password.' };
  }
}
