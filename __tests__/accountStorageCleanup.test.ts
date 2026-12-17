import { storageService } from '@/lib/storageService';
import { supabase } from '@/lib/supabase';
import { isAccountOwnedStoragePath, isAccountStorageOwner } from '@/lib/accountStorageSafety';

jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/supabase', () => ({
  SUPABASE_URL: 'https://example.supabase.co',
  supabase: {
    auth: { getUser: jest.fn() },
    storage: { from: jest.fn() },
    from: jest.fn(),
  },
}));

const ownMedia = (name: string) =>
  'https://example.supabase.co/storage/v1/object/public/media/community/user-1/' + name;

describe('account media cleanup safeguards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({
      data: { user: { id: 'user-1' } }, error: null,
    });
  });

  it('only trusts paths scoped to the current user', () => {
    expect(isAccountOwnedStoragePath('community/user-1/photo.jpg', 'user-1')).toBe(true);
    expect(isAccountOwnedStoragePath('community/other/photo.jpg', 'user-1')).toBe(false);
    expect(isAccountOwnedStoragePath('community/photo.jpg', 'user-1')).toBe(false);
    expect(isAccountOwnedStoragePath('community/user-1/../photo.jpg', 'user-1')).toBe(false);
    expect(isAccountStorageOwner('user-1', 'user-1')).toBe(true);
    expect(isAccountStorageOwner('user-1', 'other')).toBe(false);
  });

  it('deduplicates verified files before removing them', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    await storageService.deleteFilesByUrls([ownMedia('photo.jpg'), ownMedia('photo.jpg')], 'user-1', 'media');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(['community/user-1/photo.jpg']);
  });

  it('preflights ALL URLs so an invalid reference cannot cause partial deletion', async () => {
    const remove = jest.fn();
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    await expect(storageService.deleteFilesByUrls([
      ownMedia('safe.jpg'),
      'https://example.supabase.co/storage/v1/object/public/media/community/other/unsafe.jpg',
    ], 'user-1', 'media')).rejects.toThrow('Unable to verify');
    expect(remove).not.toHaveBeenCalled();
  });

  it('rejects another project and legacy unscoped media paths', async () => {
    const remove = jest.fn();
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    await expect(storageService.deleteFilesByUrls([
      'https://other.supabase.co/storage/v1/object/public/media/community/user-1/photo.jpg',
    ], 'user-1', 'media')).rejects.toThrow('Unable to verify');
    await expect(storageService.deleteFilesByUrls([
      'https://example.supabase.co/storage/v1/object/public/media/community/photo.jpg',
    ], 'user-1', 'media')).rejects.toThrow('Unable to verify');
    expect(remove).not.toHaveBeenCalled();
  });

  it('does not delete files if identity has changed', async () => {
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({
      data: { user: { id: 'someone-else' } }, error: null,
    });
    const remove = jest.fn();
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    await expect(storageService.deleteFilesByUrls([
      ownMedia('photo.jpg'),
    ], 'user-1', 'media')).rejects.toThrow('Account changed');
    expect(remove).not.toHaveBeenCalled();
  });

  it('propagates Storage removal failures', async () => {
    const remove = jest.fn().mockResolvedValue({ error: { message: 'Denied' } });
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    await expect(storageService.deleteFilesByUrls([
      ownMedia('photo.jpg'),
    ], 'user-1', 'media')).rejects.toThrow('Account media cleanup failed');
  });

  it('does not delete media before both database lookups finish', async () => {
    const remove = jest.fn();
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });
    (supabase.from as jest.Mock).mockImplementation((table: string) => {
      if (table === 'community_post') return {
        select: () => ({ eq: async () => ({
          data: [{ media_url: ownMedia('photo.jpg') }], error: null,
        }) }),
      };
      if (table === 'profiles') return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: null, error: { message: 'Unavailable' },
        }) }) }),
      };
    });
    await expect(storageService.cleanupUserStorage('user-1')).rejects.toThrow(
      'Account storage cleanup could not be verified'
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it('fails closed when the owner media lookup is denied', async () => {
    (supabase.from as jest.Mock).mockReturnValue({
      select: () => ({ eq: async () => ({
        data: null, error: { message: 'Denied' },
      }) }),
    });
    await expect(storageService.cleanupUserStorage('user-1')).rejects.toThrow(
      'Account storage cleanup could not be verified'
    );
  });
});
