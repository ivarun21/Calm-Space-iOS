import { supabase } from '@/lib/supabase';
import { clearChatCacheForUser } from '@/lib/chatMessageCache';
import { clearScreenCacheForUser } from '@/lib/screenDataCache';
import {
  beginPushLogout,
  endPushLogout,
  waitForPushRegistration,
  revokeCurrentDevicePushToken,
  clearLocalNotificationsAfterLogout,
  registerForPushNotificationsAsync,
} from '@/lib/notificationService';

export interface SessionLogoutResult {
  pushTokenRemoved: boolean;
  localNotificationsCleared: boolean;
}

/** Logout must remain possible if push cleanup is unavailable; report that
 * unverified cleanup separately. It is not proof that remote token rows have
 * been revoked without the required Supabase RLS policy.
 */
export async function signOutCurrentSession(): Promise<SessionLogoutResult> {
  let userId: string | null = null;
  let pushTokenRemoved = false;
  let signedOut = false;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error) userId = data.user?.id ?? null;

    if (userId) {
      beginPushLogout(userId);
      await waitForPushRegistration(userId);
      pushTokenRemoved = await revokeCurrentDevicePushToken(userId);

      const { data: latest, error: latestError } = await supabase.auth.getUser();
      if (latestError || latest.user?.id !== userId) {
        throw new Error('Active account changed during logout');
      }
    }

    // Chat cache phone par na rahe: logout par is account ka saara
    // cached message data saaf.
    if (userId) await Promise.all([clearChatCacheForUser(userId), clearScreenCacheForUser(userId)]);

    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw new Error('Sign-out could not be confirmed');
    signedOut = true;

    return {
      pushTokenRemoved,
      localNotificationsCleared: await clearLocalNotificationsAfterLogout(),
    };
  } finally {
    if (userId) {
      endPushLogout(userId);
      // If the server could not sign out, do not leave a successfully revoked
      // device permanently unregistered while the account remains active.
      if (!signedOut && pushTokenRemoved) {
        // Best-effort re-register; a failure here must never mask
        // the sign-out result/error this finally is unwinding.
        try {
          void registerForPushNotificationsAsync(userId)?.catch(() => undefined);
        } catch {
          // Ignored: the account stays signed in either way.
        }
      }
    }
  }
}
