/** Client-side validation only. Admin rights and data scope MUST also be
 * enforced by server-side Supabase RLS/policies. */
export function isValidAdminCommunityPost(text: string, hasMedia: boolean): boolean {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  return trimmed.length <= 5000 && (trimmed.length > 0 || hasMedia);
}

export function isValidAdminCommunityComment(text: string): boolean {
  return typeof text === 'string' && text.trim().length > 0 && text.trim().length <= 2000;
}

export function isConfirmedCommunityWrite(
  row: { id?: unknown; post_id?: unknown } | null | undefined,
  expectedPostId?: string,
): boolean {
  const id = row?.id;
  const hasId = typeof id === 'string' ? id.length > 0 :
    typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
  return Boolean(hasId && (expectedPostId === undefined || String(row?.post_id) === expectedPostId));
}

export function isConfirmedCommunityDelete(
  row: { id?: unknown } | null | undefined,
  expectedId: string,
): boolean {
  return Boolean(expectedId && row && String(row.id) === expectedId);
}

export function isActiveAdminCommunityViewer(
  requestUserId: string | null | undefined,
  sessionUserId: string | null | undefined,
): boolean {
  return Boolean(requestUserId && requestUserId === sessionUserId);
}
