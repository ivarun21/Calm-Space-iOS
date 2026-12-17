/** Deletion is limited to one authenticated account's storage namespace.
 * Older unscoped media paths require an explicit migration; they cannot be
 * safely attributed to an owner from a public URL alone. */
export function isAccountOwnedStoragePath(path: string, accountId: string): boolean {
  if (!/^[a-z0-9-]{1,64}$/i.test(accountId)) return false;
  const prefix = 'community/' + accountId + '/';
  if (!path.startsWith(prefix)) return false;
  const filename = path.slice(prefix.length);
  return /^[A-Za-z0-9_.-]+$/.test(filename) &&
    filename !== '.' && filename !== '..';
}

export function isAccountStorageOwner(
  requestedId: string | null | undefined,
  verifiedId: string | null | undefined,
): boolean {
  return Boolean(requestedId && requestedId === verifiedId);
}
