import {
  isValidAdminCommunityPost,
  isValidAdminCommunityComment,
  isConfirmedCommunityWrite,
  isConfirmedCommunityDelete,
  isActiveAdminCommunityViewer,
} from '@/lib/adminCommunitySafety';

describe('admin community content and mutation safeguards', () => {
  it('rejects blank posts without media and excessive text', () => {
    expect(isValidAdminCommunityPost('Hello', false)).toBe(true);
    expect(isValidAdminCommunityPost('', true)).toBe(true);
    expect(isValidAdminCommunityPost('  ', false)).toBe(false);
    expect(isValidAdminCommunityPost('x'.repeat(5001), false)).toBe(false);
  });
  it('rejects empty and overlong comments', () => {
    expect(isValidAdminCommunityComment('Thanks')).toBe(true);
    expect(isValidAdminCommunityComment('   ')).toBe(false);
    expect(isValidAdminCommunityComment('x'.repeat(2001))).toBe(false);
  });
  it('confirms inserted and updated rows rather than assuming success', () => {
    expect(isConfirmedCommunityWrite({ id: 'post-1' })).toBe(true);
    expect(isConfirmedCommunityWrite({ id: 'comment-1', post_id: 'post-1' }, 'post-1')).toBe(true);
    expect(isConfirmedCommunityWrite({ id: 'comment-1', post_id: 'other' }, 'post-1')).toBe(false);
    expect(isConfirmedCommunityWrite(null)).toBe(false);
    expect(isConfirmedCommunityWrite({})).toBe(false);
  });
  it('requires exact returned identifiers after deletion', () => {
    expect(isConfirmedCommunityDelete({ id: 'post-1' }, 'post-1')).toBe(true);
    expect(isConfirmedCommunityDelete({ id: 'post-2' }, 'post-1')).toBe(false);
    expect(isConfirmedCommunityDelete(null, 'post-1')).toBe(false);
  });
  it('does not reuse another signed-in account for admin data', () => {
    expect(isActiveAdminCommunityViewer('a', 'a')).toBe(true);
    expect(isActiveAdminCommunityViewer('a', 'b')).toBe(false);
    expect(isActiveAdminCommunityViewer(null, 'a')).toBe(false);
  });
});
