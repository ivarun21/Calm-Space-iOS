/** Safeguards for editing a profile from the mobile client.
 * Database RLS remains the required server-side authorization boundary.
 */
export function isAuthenticatedProfileOwner(
  requestedAccountId: string,
  signedInAccountId: string | null | undefined,
): boolean {
  return Boolean(requestedAccountId && signedInAccountId === requestedAccountId);
}

export function isConfirmedProfileDetailsUpdate(
  row: { id?: unknown; username?: unknown; name?: unknown } | null,
  requested: { id: string; username: string; name: string },
): boolean {
  return row?.id === requested.id &&
    row?.username === requested.username &&
    row?.name === requested.name;
}
