// Admin authenticator reset: an admin can remove another user's
// authenticator (MFA/TOTP) so that user can sign in with password
// only and set up a fresh authenticator code. The app has no service
// role key, so this goes through the security-definer RPC
// admin_remove_user_authenticator (see
// supabase/migrations/20261216_admin_remove_authenticator.sql), which
// only an ADMIN caller may run. Raw errors never reach the user.

import { supabase } from './supabase';

export interface AuthenticatorResetTarget {
  id: string;
  type?: string | null;
}

/**
 * The admin cannot remove their own authenticator from here (their
 * own Settings has that path), and the one admin account is never a
 * target. The RPC enforces the same rules again on the server.
 */
export function canRemoveAuthenticator(
  adminId: string | null | undefined,
  target: AuthenticatorResetTarget | null | undefined,
): boolean {
  if (!adminId || !target?.id) return false;
  if (target.id === adminId) return false;
  if ((target.type ?? '').toUpperCase() === 'ADMIN') return false;
  return true;
}

export type RemoveAuthenticatorResult =
  | { ok: true; removedCount: number }
  | { ok: false; error: string };

export async function removeUserAuthenticator(
  adminId: string,
  target: AuthenticatorResetTarget,
  client: any = supabase,
): Promise<RemoveAuthenticatorResult> {
  if (!canRemoveAuthenticator(adminId, target)) {
    return { ok: false, error: 'This authenticator cannot be removed from here.' };
  }
  try {
    const { data, error } = await client.rpc('admin_remove_user_authenticator', {
      target_user_id: target.id,
    });
    if (error) {
      return { ok: false, error: 'Authenticator could not be removed right now. Please try again.' };
    }
    const removedCount = typeof data === 'number' ? data : Number(data) || 0;
    return { ok: true, removedCount };
  } catch {
    return { ok: false, error: 'Authenticator could not be removed right now. Please try again.' };
  }
}
