/**
 * Optimistic community posting helpers (pure, unit-tested).
 * The post appears in the list the moment the user taps Post and the
 * composer closes at once — no waiting box on screen while the upload
 * runs, which is what made the composer jump up/down for 2-3 seconds.
 * The temporary row is then swapped for the confirmed server row, or
 * removed if the save fails (the caller restores the draft).
 */
import type { CommunityPost } from '@/types/Community';
import type { CommunityMediaSelection } from '@/lib/communityMedia';

export const OPTIMISTIC_POST_PREFIX = 'pending-post-';

export function makeOptimisticPostId(now = Date.now()): string {
  return `${OPTIMISTIC_POST_PREFIX}${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isOptimisticPost(post: Pick<CommunityPost, 'id'> | null | undefined): boolean {
  return Boolean(post?.id?.startsWith(OPTIMISTIC_POST_PREFIX));
}

export function makeOptimisticPost(input: {
  id: string;
  authorId: string;
  authorName?: string;
  authorUsername?: string;
  authorProfilePic?: number;
  authorType?: string;
  content: string;
  media: CommunityMediaSelection | null;
  createdAt?: string;
}): CommunityPost {
  return {
    id: input.id,
    author_id: input.authorId,
    author_name: input.authorName ?? '',
    author_username: input.authorUsername ?? '',
    author_profile_pic: input.authorProfilePic ?? 0,
    author_type: input.authorType ?? 'STUDENT',
    content: input.content || null,
    // Local file URI: the card shows the chosen photo/video instantly.
    media_url: input.media?.uri ?? null,
    media_type: input.media?.type ?? null,
    created_at: input.createdAt ?? new Date().toISOString(),
    pending: true,
  };
}

export interface CommunityPages {
  pages: CommunityPost[][];
  pageParams?: unknown[];
}

function mapPages(
  data: CommunityPages | undefined,
  fn: (posts: CommunityPost[]) => CommunityPost[],
): CommunityPages | undefined {
  if (!data?.pages?.length) return data;
  return { ...data, pages: data.pages.map((page, index) => (index === 0 ? fn(page) : page)) };
}

/** Put the optimistic post at the top of the first page (no dupes). */
export function prependOptimisticPost(
  data: CommunityPages | undefined,
  post: CommunityPost,
): CommunityPages {
  if (!data?.pages?.length) return { pages: [[post]], pageParams: [0] };
  return mapPages(data, (page) => [post, ...page.filter((p) => p.id !== post.id)])!;
}

/**
 * Swap the temporary row for the confirmed one. If a realtime refetch
 * already brought the server row (or dropped the temporary one), the
 * result still holds exactly one copy of the post.
 */
export function confirmOptimisticPost(
  data: CommunityPages | undefined,
  tempId: string,
  confirmed: CommunityPost,
): CommunityPages {
  if (!data?.pages?.length) return { pages: [[confirmed]], pageParams: [0] };
  let placed = false;
  const pages = data.pages.map((page) => {
    const next: CommunityPost[] = [];
    for (const post of page) {
      if (post.id === tempId || post.id === confirmed.id) {
        if (!placed) { next.push({ ...confirmed, pending: false }); placed = true; }
      } else {
        next.push(post);
      }
    }
    return next;
  });
  if (!placed) pages[0] = [{ ...confirmed, pending: false }, ...pages[0]];
  return { ...data, pages };
}

/** Remove the temporary row after a failed save. */
export function removeOptimisticPost(
  data: CommunityPages | undefined,
  tempId: string,
): CommunityPages | undefined {
  if (!data?.pages?.length) return data;
  return { ...data, pages: data.pages.map((page) => page.filter((p) => p.id !== tempId)) };
}

/** Same three moves for a plain post array (admin community state). */
export function prependPostToList(posts: CommunityPost[], post: CommunityPost): CommunityPost[] {
  return [post, ...posts.filter((p) => p.id !== post.id)];
}

export function confirmPostInList(
  posts: CommunityPost[],
  tempId: string,
  confirmed: CommunityPost,
): CommunityPost[] {
  let placed = false;
  const next: CommunityPost[] = [];
  for (const post of posts) {
    if (post.id === tempId || post.id === confirmed.id) {
      if (!placed) { next.push({ ...confirmed, pending: false }); placed = true; }
    } else {
      next.push(post);
    }
  }
  return placed ? next : [{ ...confirmed, pending: false }, ...next];
}

export function removePostFromList(posts: CommunityPost[], tempId: string): CommunityPost[] {
  return posts.filter((p) => p.id !== tempId);
}
