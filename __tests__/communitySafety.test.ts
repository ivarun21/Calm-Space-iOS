import {
  isMatchingCommunityAccount,
  isOwnedCommunityPost,
  isValidCommunityText,
  isValidCommunityPostText,
  isConfirmedCommunityPostInsert,
  isConfirmedCommunityCommentInsert,
  isConfirmedCommunityPostDelete,
  getOwnedCommunityMediaPath,
  normalizeJoinedProfile,
} from '@/lib/communitySafety';

describe('community owner isolation and safe mutations', () => {
  it('requires same signed-in account before use', () => {
    expect(isMatchingCommunityAccount('a','a')).toBe(true);
    expect(isMatchingCommunityAccount('a','b')).toBe(false);
    expect(isMatchingCommunityAccount('a',null)).toBe(false);
  });
  it('rejects another author and missing author', () => {
    expect(isOwnedCommunityPost({author_id:'a'},'a')).toBe(true);
    expect(isOwnedCommunityPost({author_id:'b'},'a')).toBe(false);
    expect(isOwnedCommunityPost(null,'a')).toBe(false);
  });
  it('validates nonempty comments and bounded post text', () => {
    expect(isValidCommunityText('Hello',2000)).toBe(true);
    expect(isValidCommunityText('   ',2000)).toBe(false);
    expect(isValidCommunityText('x'.repeat(2001),2000)).toBe(false);
    expect(isValidCommunityPostText('',true)).toBe(true);
    expect(isValidCommunityPostText('',false)).toBe(false);
    expect(isValidCommunityPostText('x'.repeat(5001),true)).toBe(false);
  });
  it('requires matching identity on saved posts and comments', () => {
    expect(isConfirmedCommunityPostInsert({id:'post',profile_id:'a'},'a')).toBe(true);
    expect(isConfirmedCommunityPostInsert({id:'post',profile_id:'b'},'a')).toBe(false);
    expect(isConfirmedCommunityCommentInsert({id:'c',profile_id:'a',post_id:'p'},'a','p')).toBe(true);
    expect(isConfirmedCommunityCommentInsert({id:'c',profile_id:'a',post_id:'other'},'a','p')).toBe(false);
    expect(isConfirmedCommunityPostDelete({id:'p'},'p')).toBe(true);
    expect(isConfirmedCommunityPostDelete(null,'p')).toBe(false);
  });
  it('never authorizes deleting external or another account media', () => {
    const base = 'https://example.supabase.co';
    const url='https://example.supabase.co/storage/v1/object/public/media/community/a/picture.jpg';
    expect(getOwnedCommunityMediaPath(url,'a',base)).toBe('community/a/picture.jpg');
    expect(getOwnedCommunityMediaPath(url,'b',base)).toBe(null);
    expect(getOwnedCommunityMediaPath('https://elsewhere.test/storage/v1/object/public/media/community/a/picture.jpg','a',base)).toBe(null);
    expect(getOwnedCommunityMediaPath('https://example.supabase.co/storage/v1/object/public/media/community/a/%2e%2e%2Fsecret.jpg','a',base)).toBe(null);
  });
});

describe('normalizeJoinedProfile', () => {
  const profile = { name: 'Asha', username: 'asha', profile_picture_index: 3, type: 'EXPERT' };
  it('accepts a single joined object', () => {
    expect(normalizeJoinedProfile(profile)).toEqual(profile);
  });
  it('accepts an array-wrapped join', () => {
    expect(normalizeJoinedProfile([profile])).toEqual(profile);
  });
  it('returns null for missing or malformed joins', () => {
    expect(normalizeJoinedProfile(null)).toBeNull();
    expect(normalizeJoinedProfile([])).toBeNull();
    expect(normalizeJoinedProfile('asha')).toBeNull();
  });
  it('drops non-summary and wrongly typed fields', () => {
    expect(normalizeJoinedProfile({ name: 42, email: 'a@b.c', type: 'STUDENT' })).toEqual({
      name: null, username: null, profile_picture_index: null, type: 'STUDENT',
    });
  });
});
