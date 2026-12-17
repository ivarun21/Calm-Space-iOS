import {
  profilePhotoStorageKey,
  isValidProfilePhotoIndex,
  isConfirmedProfilePhotoUpdate,
} from '@/lib/profilePhotoStorage';

describe('profile picture privacy and update checks', () => {
  it('uses distinct photo storage keys for each account, not registration numbers', () => {
    expect(profilePhotoStorageKey('account-a')).toBe('profilePic_account-a');
    expect(profilePhotoStorageKey('account-a')).not.toBe(profilePhotoStorageKey('account-b'));
    expect(profilePhotoStorageKey('account-a')).not.toBe('expertProfilePic_123');
  });

  it('rejects malformed or out-of-range avatar indices', () => {
    expect(isValidProfilePhotoIndex(0, 13)).toBe(true);
    expect(isValidProfilePhotoIndex(12, 13)).toBe(true);
    expect(isValidProfilePhotoIndex(13, 13)).toBe(false);
    expect(isValidProfilePhotoIndex(-1, 13)).toBe(false);
    expect(isValidProfilePhotoIndex(NaN, 13)).toBe(false);
    expect(isValidProfilePhotoIndex('2', 13)).toBe(false);
  });

  it('requires an updated row for the requested account and avatar', () => {
    expect(isConfirmedProfilePhotoUpdate({ id: 'a', profile_picture_index: 3 }, 'a', 3)).toBe(true);
    expect(isConfirmedProfilePhotoUpdate(null, 'a', 3)).toBe(false);
    expect(isConfirmedProfilePhotoUpdate({ id: 'b', profile_picture_index: 3 }, 'a', 3)).toBe(false);
    expect(isConfirmedProfilePhotoUpdate({ id: 'a', profile_picture_index: 4 }, 'a', 3)).toBe(false);
  });
});
