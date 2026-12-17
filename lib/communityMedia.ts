/**
 * Community photo/video: pick, validate and upload.
 * Shared by student, peer, expert and admin community — the same
 * limits and the same clear messages for every role. Uploads land in
 * the caller's own storage folder (community/<uid>/<file>) so storage
 * policies and account deletion can scope them.
 */
import { supabase } from '@/lib/supabase';

export type CommunityMediaType = 'image' | 'video';

export interface CommunityMediaSelection {
  uri: string;
  type: CommunityMediaType;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  /** Video length in milliseconds, when the picker reports it. */
  durationMs?: number | null;
}

export const COMMUNITY_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const COMMUNITY_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const COMMUNITY_VIDEO_MAX_DURATION_MS = 3 * 60 * 1000;

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
};
const VIDEO_MIME_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-m4v': 'm4v',
};
const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime',
  webm: 'video/webm', m4v: 'video/x-m4v',
};

/** Error whose message is safe and clear enough to show to the user. */
export class CommunityMediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CommunityMediaError';
  }
}

export function formatMediaSize(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionOf(nameOrUri: string | null | undefined): string {
  const clean = String(nameOrUri ?? '').split(/[?#]/)[0];
  const match = clean.match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : '';
}

/**
 * Resolve the real extension + content type for a selection. The old
 * code always uploaded ".jpg"/".mp4", so a PNG or MOV file could be
 * rejected by the bucket or served with the wrong type.
 */
export function resolveCommunityMediaKind(
  selection: Pick<CommunityMediaSelection, 'uri' | 'type' | 'fileName' | 'mimeType'>,
): { extension: string; contentType: string } | null {
  const mime = String(selection.mimeType ?? '').toLowerCase().split(';')[0].trim();
  const table = selection.type === 'image' ? IMAGE_MIME_EXT : VIDEO_MIME_EXT;
  if (mime && table[mime]) return { extension: table[mime], contentType: mime === 'image/jpg' ? 'image/jpeg' : mime };
  if (mime && !table[mime]) return null;
  const ext = extensionOf(selection.fileName) || extensionOf(selection.uri);
  const extMime = EXT_MIME[ext];
  if (ext && extMime && table[extMime]) return { extension: ext === 'jpeg' ? 'jpg' : ext, contentType: extMime };
  if (ext && extMime) return null; // e.g. a video file picked as "image"
  // Picker gave no usable name/type (some Android galleries): fall back
  // to the common container for the declared kind.
  return selection.type === 'image'
    ? { extension: 'jpg', contentType: 'image/jpeg' }
    : { extension: 'mp4', contentType: 'video/mp4' };
}

export type CommunityMediaCheck = { ok: true } | { ok: false; message: string };

/** Size/type/length limits with a clear, user-ready message. */
export function validateCommunityMedia(
  selection: CommunityMediaSelection,
): CommunityMediaCheck {
  if (!selection?.uri || (selection.type !== 'image' && selection.type !== 'video')) {
    return { ok: false, message: 'Please choose a photo or video again.' };
  }
  if (!resolveCommunityMediaKind(selection)) {
    return {
      ok: false,
      message: selection.type === 'image'
        ? 'This photo type is not supported. Please choose a JPG, PNG or WebP photo.'
        : 'This video type is not supported. Please choose an MP4 or MOV video.',
    };
  }
  const size = selection.fileSize;
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
    const limit = selection.type === 'image'
      ? COMMUNITY_IMAGE_MAX_BYTES : COMMUNITY_VIDEO_MAX_BYTES;
    if (size > limit) {
      return {
        ok: false,
        message: selection.type === 'image'
          ? `This photo is ${formatMediaSize(size)}. Photos up to 10 MB can be posted — please choose a smaller photo.`
          : `This video is ${formatMediaSize(size)}. Videos up to 50 MB can be posted — please choose a smaller or shorter video.`,
      };
    }
  }
  if (selection.type === 'video' &&
      typeof selection.durationMs === 'number' &&
      selection.durationMs > COMMUNITY_VIDEO_MAX_DURATION_MS) {
    return { ok: false, message: 'Videos up to 3 minutes can be posted — please choose a shorter video.' };
  }
  return { ok: true };
}

/** Map a raw storage/network failure to a clear message; never raw. */
export function friendlyCommunityMediaError(error: unknown): string {
  if (error instanceof CommunityMediaError) return error.message;
  const raw = String(
    (error as { message?: unknown } | null)?.message ?? error ?? '',
  ).toLowerCase();
  if (raw.includes('payload too large') || raw.includes('entity too large') ||
      raw.includes('file size') || raw.includes('exceeded')) {
    return 'This file is too large to post. Photos up to 10 MB and videos up to 50 MB are allowed.';
  }
  if (raw.includes('mime') || raw.includes('invalid_mime') || raw.includes('not supported') ||
      raw.includes('invalid content-type') || raw.includes('415')) {
    return 'This file type is not supported. Please choose a JPG/PNG photo or an MP4/MOV video.';
  }
  if (raw.includes('bucket not found') || raw.includes('bucket_not_found')) {
    return 'Photo/video posting is not set up on the server yet. Your text post can still be shared without media.';
  }
  if (raw.includes('row-level security') || raw.includes('unauthorized') ||
      raw.includes('permission') || raw.includes('403')) {
    return 'You do not have permission to upload this file. Please sign in again and retry.';
  }
  if (raw.includes('network') || raw.includes('fetch') || raw.includes('timeout')) {
    return 'Upload stopped because of the connection. Please check your internet and try again.';
  }
  return 'The photo/video could not be uploaded. Please try again.';
}

/**
 * Pick one photo or video for a community post. Returns null when the
 * user cancels; throws CommunityMediaError (clear message) when the
 * chosen file breaks a limit, so no role silently does nothing.
 * allowsEditing stays off: on Android it forces a crop step and fails
 * outright for many videos.
 */
export async function pickCommunityMedia(): Promise<CommunityMediaSelection | null> {
  let result;
  try {
    const ImagePicker = await import('expo-image-picker');
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsEditing: false,
      allowsMultipleSelection: false,
      quality: 0.85,
      videoMaxDuration: COMMUNITY_VIDEO_MAX_DURATION_MS / 1000,
      exif: false,
    });
  } catch {
    throw new CommunityMediaError('Could not open your gallery. Please try again.');
  }
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  const selection: CommunityMediaSelection = {
    uri: asset.uri,
    type: asset.type === 'video' ? 'video' : 'image',
    fileName: asset.fileName ?? null,
    mimeType: asset.mimeType ?? null,
    fileSize: asset.fileSize ?? null,
    durationMs: asset.duration ?? null,
  };
  const check = validateCommunityMedia(selection);
  if (!check.ok) throw new CommunityMediaError(check.message);
  return selection;
}

export async function uploadCommunityMedia(
  uri: string,
  type: CommunityMediaType,
  ownerId: string,
  verifyOwner: (ownerId: string) => Promise<boolean>,
  meta?: Partial<CommunityMediaSelection>,
): Promise<string> {
  const selection: CommunityMediaSelection = { uri, type, ...meta };
  if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
    throw new CommunityMediaError('Please choose the photo or video again.');
  }
  if (!await verifyOwner(ownerId)) {
    throw new CommunityMediaError('Your account changed. Please sign in again and retry.');
  }
  // NOTE: expo-file-system's legacy getInfoAsync throws on SDK 55 when
  // imported from 'expo-file-system', which made every upload report
  // "file could not be found". Reading the file is the existence check:
  // fetch handles both file:// (picker cache copy) and content:// URIs.
  const check = validateCommunityMedia(selection);
  if (!check.ok) throw new CommunityMediaError(check.message);
  const kind = resolveCommunityMediaKind(selection);
  if (!kind) throw new CommunityMediaError(friendlyCommunityMediaError(new Error('mime')));

  const name = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${kind.extension}`;
  const path = `community/${ownerId}/${name}`;
  let body: ArrayBuffer;
  try {
    // ArrayBuffer (not Blob) is the reliable upload body on React Native.
    const response = await fetch(uri);
    if (!response.ok) throw new Error(`read failed ${response.status}`);
    body = await response.arrayBuffer();
  } catch {
    throw new CommunityMediaError('That file could not be read on this phone. Please choose it again.');
  }
  if (!body.byteLength) {
    throw new CommunityMediaError('That file looks empty. Please choose another photo or video.');
  }
  // Picker size can be missing/wrong; the real bytes decide the limit.
  const sizeCheck = validateCommunityMedia({ ...selection, fileSize: body.byteLength });
  if (!sizeCheck.ok) throw new CommunityMediaError(sizeCheck.message);
  if (!await verifyOwner(ownerId)) {
    throw new CommunityMediaError('Your account changed. Please sign in again and retry.');
  }
  const { error } = await supabase.storage.from('media').upload(path, body, {
    contentType: kind.contentType,
    upsert: false,
  });
  if (error) throw new CommunityMediaError(friendlyCommunityMediaError(error));
  const { data: url } = supabase.storage.from('media').getPublicUrl(path);
  if (!url?.publicUrl) {
    throw new CommunityMediaError('The upload finished but its link could not be created. Please try again.');
  }
  return url.publicUrl;
}
