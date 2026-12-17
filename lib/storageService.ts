import { supabase, SUPABASE_URL } from './supabase';
import { logger } from './logger';
import { isAccountOwnedStoragePath, isAccountStorageOwner } from './accountStorageSafety';

function ownedStoragePath(url: string, bucket: string, accountId: string): string | null {
  if (!/^[a-z0-9_-]{1,64}$/i.test(bucket)) return null;
  try {
    const parsed = new URL(url);
    const project = new URL(SUPABASE_URL);
    if (parsed.protocol !== 'https:' || parsed.origin !== project.origin) return null;
    for (const access of ['public', 'sign']) {
      const prefix = '/storage/v1/object/' + access + '/' + bucket + '/';
      if (!parsed.pathname.startsWith(prefix)) continue;
      const encodedPath = parsed.pathname.slice(prefix.length);
      // Encoded separators and traversal segments must never become Storage keys.
      if (/%2f|%5c/i.test(encodedPath)) return null;
      const path = decodeURIComponent(encodedPath);
      return isAccountOwnedStoragePath(path, accountId) ? path : null;
    }
  } catch {
    return null;
  }
  return null;
}

async function assertCurrentStorageOwner(userId: string): Promise<void> {
  if (!userId) throw new Error('Account identity is required for storage cleanup');
  const { data, error } = await supabase.auth.getUser();
  if (error || !isAccountStorageOwner(userId, data.user?.id)) {
    throw new Error('Account changed during storage cleanup');
  }
}

/** Client-side account media cleanup. The server must independently apply
 * Storage RLS; this method cannot make the overall account deletion atomic.
 */
export const storageService = {
  /**
   * Validate ALL URLs before removing any files. Never delete an arbitrary
   * media URL merely because an account's post record referenced it.
   */
  async deleteFilesByUrls(
    urls: (string | null)[], accountId: string, bucket: string = 'media',
  ): Promise<void> {
    const paths = new Set<string>();
    for (const url of urls) {
      if (!url || !url.trim()) continue;
      // External non-Storage links are not objects this app owns.
      if (!url.includes('/storage/v1/object/')) continue;
      const path = ownedStoragePath(url, bucket, accountId);
      if (!path) throw new Error('Unable to verify an owned storage object');
      paths.add(path);
    }
    if (!paths.size) return;

    const items = [...paths];
    // A valid path list must be constructed before the first destructive call.
    for (let i = 0; i < items.length; i += 100) {
      await assertCurrentStorageOwner(accountId);
      const { error } = await supabase.storage.from(bucket).remove(items.slice(i, i + 100));
      if (error) {
        logger.warn('Failed to remove account-owned storage objects');
        throw new Error('Account media cleanup failed');
      }
    }
  },

  /** Read both current and legacy post ownership before ANY Storage deletion.
   * Legacy URLs outside community/<accountId>/ are intentionally rejected.
   */
  async cleanupUserStorage(userId: string): Promise<void> {
    try {
      await assertCurrentStorageOwner(userId);
      const { data: ownedPosts, error: ownedError } = await supabase
        .from('community_post')
        .select('media_url')
        .eq('profile_id', userId);
      if (ownedError) throw new Error('Unable to verify community media for account deletion');

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('registration_number')
        .eq('id', userId)
        .maybeSingle();
      if (profileError) throw new Error('Unable to verify account media ownership');

      let legacyUrls: (string | null)[] = [];
      if (profile?.registration_number != null) {
        const { data: legacy, error: legacyError } = await supabase
          .from('community_post')
          .select('media_url')
          .eq('user_id', String(profile.registration_number))
          .is('profile_id', null);
        if (legacyError) throw new Error('Unable to verify legacy community media');
        legacyUrls = (legacy ?? []).map(row => row.media_url);
      }

      // Validate all owned and legacy rows before deleting even one object.
      const urls = [...(ownedPosts ?? []).map(row => row.media_url), ...legacyUrls];
      await assertCurrentStorageOwner(userId);
      await this.deleteFilesByUrls(urls, userId, 'media');
    } catch {
      logger.warn('Account storage cleanup did not finish');
      throw new Error('Account storage cleanup could not be verified');
    }
  },
};
