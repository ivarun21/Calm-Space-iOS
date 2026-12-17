/**
 * Community photo/video upload read path.
 * Regression: expo-file-system's legacy getInfoAsync throws on SDK 55
 * when imported from 'expo-file-system', so every student photo post
 * failed with "file could not be found on this phone". The upload must
 * read the file (fetch) instead of gating on that legacy call.
 */
const mockUpload = jest.fn(async () => ({ error: null }));
const mockGetPublicUrl = jest.fn((path: string) => ({
  data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/media/${path}` },
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: jest.fn(() => ({ upload: mockUpload, getPublicUrl: mockGetPublicUrl })),
    },
  },
  SUPABASE_URL: 'https://example.supabase.co',
}));

import * as fs from 'fs';
import * as path from 'path';

import { friendlyCommunityMediaError, uploadCommunityMedia } from '@/lib/communityMedia';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const verifyOwner = async () => true;

describe('community media upload', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('uploads a real photo read from a file:// uri', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer,
    })) as any;
    const url = await uploadCommunityMedia(
      'file:///data/user/0/app/cache/ImagePicker/photo.jpg',
      'image',
      'user-1',
      verifyOwner,
      { fileName: 'photo.jpg', mimeType: 'image/jpeg', fileSize: 4 },
    );
    expect(url).toContain('/media/community/user-1/');
    expect(url.endsWith('.jpg')).toBe(true);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    const [pathArg, body, opts] = mockUpload.mock.calls[0] as any[];
    expect(pathArg).toMatch(/^community\/user-1\/.+\.jpg$/);
    expect(body.byteLength).toBe(4);
    expect(opts.contentType).toBe('image/jpeg');
  });

  it('uploads a video read from a content:// uri', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array(1024).buffer,
    })) as any;
    const url = await uploadCommunityMedia(
      'content://media/external/video/42',
      'video',
      'user-2',
      verifyOwner,
      { fileName: 'clip.mp4', mimeType: 'video/mp4', fileSize: 1024, durationMs: 5000 },
    );
    expect(url).toContain('/media/community/user-2/');
    expect(url.endsWith('.mp4')).toBe(true);
    expect((mockUpload.mock.calls[0] as any[])[2].contentType).toBe('video/mp4');
  });

  it('clear error when the file truly cannot be read', async () => {
    global.fetch = jest.fn(async () => { throw new Error('ENOENT'); }) as any;
    await expect(uploadCommunityMedia(
      'file:///gone.jpg', 'image', 'user-1', verifyOwner,
      { fileName: 'gone.jpg', mimeType: 'image/jpeg' },
    )).rejects.toThrow('could not be read on this phone');
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('supabase client sets no global Content-Type that breaks storage upload', () => {
    // Regression 17 Dec 2026: global 'Content-Type: application/json'
    // rode along on storage uploads and collided with the file type;
    // server answered 415 Invalid Content-Type header for every
    // community photo/video (and resource) upload, all roles.
    const source = read('src/services/supabase/client.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(source).not.toMatch(/['"]Content-Type['"]\s*:/);
    expect(friendlyCommunityMediaError(new Error('Invalid Content-Type header')))
      .toContain('not supported');
  });

  it('never gates upload on the SDK 55 legacy getInfoAsync', () => {
    for (const file of ['lib/communityMedia.ts', 'src/shared/utils.ts']) {
      // Comments may name the legacy API; only real code must not use it.
      const source = read(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(source).not.toContain('.getInfoAsync(');
      expect(source).not.toContain("from 'expo-file-system'");
      expect(source).not.toContain("require('expo-file-system')");
    }
  });
});
