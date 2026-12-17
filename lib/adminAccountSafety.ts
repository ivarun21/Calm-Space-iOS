import { supabase } from '@/lib/supabase';

export function isVerifiedAdminAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
  profile: { id?: unknown; type?: unknown } | null | undefined,
): boolean {
  return Boolean(requestedId && requestedId === authenticatedId &&
    profile?.id === requestedId && profile?.type === 'ADMIN');
}

export function isAllowedAdminRoleChange(
  requesterId: string | null | undefined,
  targetId: string | null | undefined,
  newType: string,
): boolean {
  return Boolean(requesterId && targetId && requesterId !== targetId &&
    ['STUDENT', 'PEER', 'EXPERT'].includes(newType));
}

export function isConfirmedAdminRoleUpdate(
  saved: { id?: unknown; type?: unknown } | null | undefined,
  targetId: string,
  newType: string,
): boolean {
  return Boolean(saved && targetId && saved.id === targetId && saved.type === newType);
}

/** Defense-in-depth: client checks never replace server-enforced ADMIN RLS/RPC rules.
 * Ek baar verify ho jaaye to 60 second tak wahi jawab chalta hai aur
 * ek saath aayi calls ek hi check share karti hain — pehle har fetch
 * se pehle aur baad mein 3-3 network roundtrip lagte the, isliye admin
 * panel slow khulta tha. Asli rok server RLS hai. */
const VERIFY_TTL_MS = 60_000;
let verified: { id: string; at: number } | null = null;
let inFlight: { id: string; promise: Promise<boolean> } | null = null;

export function verifyActiveAdminAccount(expectedId: string | null | undefined): Promise<boolean> {
  if (!expectedId) return Promise.resolve(false);
  if (verified?.id === expectedId && Date.now() - verified.at < VERIFY_TTL_MS) {
    return Promise.resolve(true);
  }
  if (inFlight?.id === expectedId) return inFlight.promise;
  const promise = (async (): Promise<boolean> => {
    try {
      const [identity, profile] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from('profiles').select('id, type').eq('id', expectedId).maybeSingle(),
      ]);
      const ok = !identity.error && !profile.error &&
        isVerifiedAdminAccount(expectedId, identity.data.user?.id, profile.data);
      if (ok) verified = { id: expectedId, at: Date.now() };
      else if (verified?.id === expectedId) verified = null;
      return ok;
    } catch {
      return false;
    } finally {
      if (inFlight?.id === expectedId) inFlight = null;
    }
  })();
  inFlight = { id: expectedId, promise };
  return promise;
}

export type AdminRequestStatus = 'approved' | 'pending' | 'rejected';

/**
 * Only a real status from the profile row may be shown. Profiles without
 * a request_status get null (no badge) instead of a fabricated APPROVED.
 */
export function normalizeAdminRequestStatus(value: unknown): AdminRequestStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized === 'approved' || normalized === 'pending' || normalized === 'rejected'
    ? normalized
    : null;
}
