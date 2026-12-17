/**
 * Points 3 / 17 / 18: session delete removes the row (not a cancelled
 * row left in history), community photo/video limits with clear
 * messages for every role, and optimistic posting (no shaking box).
 */
jest.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: jest.fn() } },
}));

import {
  friendlyCommunityMediaError,
  resolveCommunityMediaKind,
  validateCommunityMedia,
  COMMUNITY_IMAGE_MAX_BYTES,
  COMMUNITY_VIDEO_MAX_BYTES,
} from '@/lib/communityMedia';
import {
  confirmOptimisticPost,
  confirmPostInList,
  isOptimisticPost,
  makeOptimisticPost,
  prependOptimisticPost,
  prependPostToList,
  removeOptimisticPost,
  removePostFromList,
} from '@/lib/communityOptimistic';
import {
  isMissingDeleteRpc,
  planBookingRemoval,
  visibleSessionHistory,
} from '@/lib/bookingDelete';
import type { CommunityPost } from '@/types/Community';

const post = (id: string): CommunityPost => ({
  id,
  author_id: 'a',
  author_name: '',
  author_username: '',
  author_profile_pic: 0,
  author_type: 'STUDENT',
  content: id,
  media_url: null,
  media_type: null,
  created_at: '2026-12-16T00:00:00.000Z',
});

describe('3. session delete rules', () => {
  it('only the student who booked it may remove it', () => {
    const booking = { id: 'b1', student_id: 's1', expert_id: 'e1', status: 'pending' };
    expect(planBookingRemoval(booking, 's1').allowed).toBe(true);
    expect(planBookingRemoval(booking, 's2').allowed).toBe(false);
    expect(planBookingRemoval(booking, 'e1').allowed).toBe(false);
    expect(planBookingRemoval(null, 's1').allowed).toBe(false);
    expect(planBookingRemoval(booking, undefined).allowed).toBe(false);
  });

  it('frees the slot only for pending/approved, peer table for peer sessions', () => {
    const base = { id: 'b1', student_id: 's1' };
    expect(planBookingRemoval({ ...base, status: 'pending' }, 's1').freeSlot).toBe(true);
    expect(planBookingRemoval({ ...base, status: 'approved' }, 's1').freeSlot).toBe(true);
    expect(planBookingRemoval({ ...base, status: 'rejected' }, 's1').freeSlot).toBe(false);
    expect(planBookingRemoval({ ...base, status: 'completed' }, 's1').freeSlot).toBe(false);
    expect(planBookingRemoval(
      { ...base, status: 'pending', session_type: 'peer_listener' }, 's1',
    ).isPeer).toBe(true);
  });

  it('cancelled rows never show in student history/recent', () => {
    const rows = [
      { id: '1', status: 'pending' },
      { id: '2', status: 'cancelled' },
      { id: '3', status: 'Cancelled' },
      { id: '4', status: 'approved' },
    ];
    expect(visibleSessionHistory(rows).map((r) => r.id)).toEqual(['1', '4']);
    expect(visibleSessionHistory(null)).toEqual([]);
  });

  it('recognises a not-yet-live delete RPC for the fallback path', () => {
    expect(isMissingDeleteRpc({ code: 'PGRST202', message: 'x' })).toBe(true);
    expect(isMissingDeleteRpc({ code: '42883', message: 'x' })).toBe(true);
    expect(isMissingDeleteRpc({
      message: 'Could not find the function public.delete_my_booking in the schema cache',
    })).toBe(true);
    expect(isMissingDeleteRpc({ code: '42501', message: 'not your booking' })).toBe(false);
    expect(isMissingDeleteRpc(null)).toBe(false);
  });
});

describe('17. community photo/video limits and types', () => {
  it('accepts a normal photo and video for any role', () => {
    expect(validateCommunityMedia({
      uri: 'file:///p.jpg', type: 'image', mimeType: 'image/jpeg', fileSize: 2_000_000,
    }).ok).toBe(true);
    expect(validateCommunityMedia({
      uri: 'file:///v.mp4', type: 'video', mimeType: 'video/mp4',
      fileSize: 20_000_000, durationMs: 60_000,
    }).ok).toBe(true);
  });

  it('rejects oversize photo/video with the limit in the message', () => {
    const photo = validateCommunityMedia({
      uri: 'file:///p.jpg', type: 'image', fileSize: COMMUNITY_IMAGE_MAX_BYTES + 1,
    });
    expect(photo.ok).toBe(false);
    if (!photo.ok) expect(photo.message).toContain('10 MB');
    const video = validateCommunityMedia({
      uri: 'file:///v.mp4', type: 'video', fileSize: COMMUNITY_VIDEO_MAX_BYTES + 1,
    });
    expect(video.ok).toBe(false);
    if (!video.ok) expect(video.message).toContain('50 MB');
  });

  it('rejects a video longer than 3 minutes and unsupported types', () => {
    const long = validateCommunityMedia({
      uri: 'file:///v.mp4', type: 'video', durationMs: 4 * 60 * 1000,
    });
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.message).toContain('3 minutes');
    expect(validateCommunityMedia({
      uri: 'file:///doc.pdf', type: 'image', mimeType: 'application/pdf',
    }).ok).toBe(false);
    expect(validateCommunityMedia({
      uri: 'file:///v.mp4', type: 'image', mimeType: 'video/mp4',
    }).ok).toBe(false);
  });

  it('keeps the real extension/content type instead of forcing jpg/mp4', () => {
    expect(resolveCommunityMediaKind({
      uri: 'file:///p.png', type: 'image', mimeType: 'image/png',
    })).toEqual({ extension: 'png', contentType: 'image/png' });
    expect(resolveCommunityMediaKind({
      uri: 'file:///v.mov', type: 'video', mimeType: 'video/quicktime',
    })).toEqual({ extension: 'mov', contentType: 'video/quicktime' });
    expect(resolveCommunityMediaKind({
      uri: 'file:///IMG_1.HEIC', type: 'image',
    })).toEqual({ extension: 'heic', contentType: 'image/heic' });
  });

  it('turns raw storage errors into clear messages, never raw text', () => {
    expect(friendlyCommunityMediaError(new Error('Bucket not found')))
      .toContain('not set up on the server');
    expect(friendlyCommunityMediaError(new Error('Payload too large')))
      .toContain('too large');
    expect(friendlyCommunityMediaError(new Error('new row violates row-level security policy')))
      .toContain('permission');
    const generic = friendlyCommunityMediaError(new Error('pg internal xyzzy'));
    expect(generic).not.toContain('xyzzy');
  });
});

describe('18. optimistic posting (instant, no duplicate, clean failure)', () => {
  const optimistic = makeOptimisticPost({
    id: 'pending-post-1',
    authorId: 's1',
    content: 'hello',
    media: { uri: 'file:///p.jpg', type: 'image' },
  });

  it('shows the post at once with its local photo and pending flag', () => {
    expect(isOptimisticPost(optimistic)).toBe(true);
    expect(optimistic.pending).toBe(true);
    expect(optimistic.media_url).toBe('file:///p.jpg');
    const pages = prependOptimisticPost(
      { pages: [[post('old')]], pageParams: [0] }, optimistic,
    );
    expect(pages.pages[0].map((p) => p.id)).toEqual(['pending-post-1', 'old']);
  });

  it('swaps the temporary row for the confirmed row exactly once', () => {
    const confirmed = { ...optimistic, id: 'server-1', media_url: 'https://x/p.jpg' };
    const withTemp = prependOptimisticPost(
      { pages: [[post('old')]], pageParams: [0] }, optimistic,
    );
    const done = confirmOptimisticPost(withTemp, 'pending-post-1', confirmed);
    expect(done.pages[0].map((p) => p.id)).toEqual(['server-1', 'old']);
    expect(done.pages[0][0].pending).toBe(false);
    // Realtime refetch already delivered the server row: still one copy.
    const raced = { pages: [[confirmed, optimistic, post('old')]], pageParams: [0] };
    expect(confirmOptimisticPost(raced, 'pending-post-1', confirmed)
      .pages[0].map((p) => p.id)).toEqual(['server-1', 'old']);
    // Refetch dropped the temporary row: confirmed post still appears.
    const dropped = { pages: [[post('old')]], pageParams: [0] };
    expect(confirmOptimisticPost(dropped, 'pending-post-1', confirmed)
      .pages[0].map((p) => p.id)).toEqual(['server-1', 'old']);
  });

  it('removes the temporary row on failure (admin list helpers too)', () => {
    const withTemp = prependOptimisticPost(
      { pages: [[post('old')]], pageParams: [0] }, optimistic,
    );
    expect(removeOptimisticPost(withTemp, 'pending-post-1')?.pages[0]
      .map((p) => p.id)).toEqual(['old']);
    const list = prependPostToList([post('old')], optimistic);
    expect(confirmPostInList(list, 'pending-post-1', { ...optimistic, id: 's9' })
      .map((p) => p.id)).toEqual(['s9', 'old']);
    expect(removePostFromList(list, 'pending-post-1').map((p) => p.id)).toEqual(['old']);
  });

  it('student/peer optimistic rows stay anonymous', () => {
    expect(optimistic.author_name).toBe('');
    expect(optimistic.author_username).toBe('');
  });
});
