/** UI validation only. Real community ownership, moderation and read access
 * must be enforced in Supabase RLS with authenticated-user identity. */
export function isMatchingCommunityAccount(
  expectedUserId: string | null | undefined,
  verifiedUserId: string | null | undefined,
): boolean {
  return Boolean(expectedUserId && expectedUserId === verifiedUserId);
}

export function isOwnedCommunityPost(
  post: { author_id?: unknown } | null | undefined,
  userId: string | null | undefined,
): boolean {
  return Boolean(userId && post?.author_id === userId);
}

export function isValidCommunityText(text: string, limit: number): boolean {
  return typeof text === 'string' && text.trim().length > 0 &&
    text.trim().length <= limit;
}

export function isValidCommunityPostText(text: string, hasMedia: boolean): boolean {
  return typeof text === 'string' && text.trim().length <= 5000 &&
    (text.trim().length > 0 || hasMedia);
}

export function isConfirmedCommunityPostInsert(
  row: { id?: unknown; profile_id?: unknown } | null | undefined,
  ownerId: string,
): boolean {
  return Boolean(ownerId && typeof row?.id === 'string' && row.id.length > 0 &&
    row.profile_id === ownerId);
}

export function isConfirmedCommunityCommentInsert(
  row: { id?: unknown; profile_id?: unknown; post_id?: unknown } | null | undefined,
  ownerId: string,
  postId: string,
): boolean {
  return Boolean(isConfirmedCommunityPostInsert(row, ownerId) &&
    postId && row?.post_id === postId);
}

export function isConfirmedCommunityPostDelete(
  row: { id?: unknown } | null | undefined,
  postId: string,
): boolean {
  return Boolean(postId && row?.id === postId);
}

/** Refuse arbitrary/external media URLs and encoded path separators. Only allow
 * media stored in the current user's community folder to be deleted. */
export function getOwnedCommunityMediaPath(
  publicUrl: string,
  userId: string,
  supabaseUrl: string,
): string | null {
  if (!userId || !/^[a-z0-9-]+$/i.test(userId)) return null;
  try {
    const parsed = new URL(publicUrl);
    const expectedOrigin = new URL(supabaseUrl).origin;
    if (parsed.protocol !== 'https:' || parsed.origin !== expectedOrigin) return null;
    const marker = '/storage/v1/object/public/media/community/' + userId + '/';
    if (!parsed.pathname.startsWith(marker)) return null;
    const basename = parsed.pathname.slice(marker.length);
    if (!/^[A-Za-z0-9_.-]+$/.test(basename) || basename === '.' || basename === '..') return null;
    return 'community/' + userId + '/' + basename;
  } catch {
    return null;
  }
}

export interface JoinedProfileSummary {
  name: string | null;
  username: string | null;
  profile_picture_index: number | null;
  type: string | null;
}

/** Supabase joins may arrive as a single object or an array depending on
 * the relationship shape. Normalize defensively and only keep the public
 * summary fields the community UI is allowed to display. */
export function normalizeJoinedProfile(value: unknown): JoinedProfileSummary | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  return {
    name: typeof record.name === 'string' ? record.name : null,
    username: typeof record.username === 'string' ? record.username : null,
    profile_picture_index:
      typeof record.profile_picture_index === 'number' ? record.profile_picture_index : null,
    type: typeof record.type === 'string' ? record.type : null,
  };
}
