import { initialsForName, resolveProfilePictureIndex } from '@/lib/chatAvatar';

describe('chat avatar DP', () => {
  it('uses the saved profile picture index, including 0', () => {
    expect(resolveProfilePictureIndex(0, 13)).toBe(0);
    expect(resolveProfilePictureIndex(7, 13)).toBe(7);
    expect(resolveProfilePictureIndex('3', 13)).toBe(3);
  });

  it('falls back to initials when no photo is saved', () => {
    expect(resolveProfilePictureIndex(null, 13)).toBeNull();
    expect(resolveProfilePictureIndex(undefined, 13)).toBeNull();
    expect(resolveProfilePictureIndex('', 13)).toBeNull();
    expect(resolveProfilePictureIndex(13, 13)).toBeNull();
    expect(resolveProfilePictureIndex(-1, 13)).toBeNull();
    expect(resolveProfilePictureIndex(1.5, 13)).toBeNull();
  });

  it('builds initials from the name', () => {
    expect(initialsForName('Varun Kumar')).toBe('VK');
    expect(initialsForName('  aisha  khan ')).toBe('AK');
    expect(initialsForName('Rahul')).toBe('R');
    expect(initialsForName('')).toBe('?');
    expect(initialsForName(null)).toBe('?');
  });
});
