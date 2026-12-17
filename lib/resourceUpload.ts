import { supabase } from './supabase';
import { logger } from './logger';

// Expert/admin resource upload: file goes to the existing
// library_pdfs bucket, the row goes to the existing library table,
// so students see it in Learning Support with no extra wiring.

export const RESOURCE_MAX_BYTES = 20 * 1024 * 1024;
export const RESOURCE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'application/x-pdf': 'application/pdf',
  'application/acrobat': 'application/pdf',
};

/**
 * Android document picker kabhi mimeType khaali ya alag naam se deta
 * hai (image/jpg, application/x-pdf), isliye file ke naam se bhi
 * type pakdo — warna sahi PDF/JPG bhi ruk jaata tha.
 */
export function resolveResourceMimeType(
  mimeType?: string | null,
  fileName?: string | null,
): string | null {
  const mime = String(mimeType ?? '').toLowerCase().split(';')[0].trim();
  const normalized = MIME_ALIASES[mime] ?? mime;
  if (RESOURCE_TYPES.includes(normalized)) return normalized;
  const ext = String(fileName ?? '').split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return (ext && EXT_MIME[ext]) || null;
}

export function validateResourceInput(input: {
  title: string;
  mimeType?: string | null;
  fileName?: string | null;
  size?: number | null;
}): { ok: true; title: string; mimeType: string } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) {
    return { ok: false, error: 'Give the resource a title (3 to 120 letters).' };
  }
  const mimeType = resolveResourceMimeType(input.mimeType, input.fileName);
  if (!mimeType) {
    return { ok: false, error: 'Only PDF, JPG or PNG files can be uploaded.' };
  }
  if (input.size != null && input.size > RESOURCE_MAX_BYTES) {
    return { ok: false, error: 'File is too large. Keep it under 20 MB.' };
  }
  return { ok: true, title, mimeType };
}

export function resourceStoragePath(userId: string, fileName: string, now = Date.now()): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'resource.pdf';
  return `expert/${userId}/${now}-${safe}`;
}

/** Error jiska message user ko seedha dikhaya ja sakta hai. */
export class ResourceUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResourceUploadError';
  }
}

export async function uploadLearningResource(input: {
  userId: string;
  title: string;
  description: string;
  category: string;
  uri: string;
  fileName: string;
  mimeType: string;
}): Promise<void> {
  const mimeType = resolveResourceMimeType(input.mimeType, input.fileName);
  if (!mimeType) {
    throw new ResourceUploadError('Only PDF, JPG or PNG files can be uploaded.');
  }
  // File padhna hi asal jaanch hai: fetch file:// (picker cache copy)
  // aur content:// dono sambhalta hai. Pehle response check hi nahi
  // hota tha, isliye khaali/tooti file bhi upload hone jaati thi aur
  // server mana kar deta tha — user ko wajah pata hi nahi chalti thi.
  let data: ArrayBuffer;
  try {
    const response = await fetch(input.uri);
    if (!response.ok) throw new Error(`read failed ${response.status}`);
    data = await response.arrayBuffer();
  } catch (error) {
    logger.error('Resource file read failed', error);
    throw new ResourceUploadError(
      'That file could not be read on this phone. Please choose it again.');
  }
  if (!data.byteLength) {
    throw new ResourceUploadError('That file looks empty. Please choose another file.');
  }
  if (data.byteLength > RESOURCE_MAX_BYTES) {
    throw new ResourceUploadError('File is too large. Keep it under 20 MB.');
  }
  const path = resourceStoragePath(input.userId, input.fileName);
  const { error: uploadError } = await supabase.storage
    .from('library_pdfs')
    .upload(path, data, { contentType: mimeType, upsert: false });
  if (uploadError) {
    logger.error('Resource storage upload failed', uploadError);
    throw new ResourceUploadError(
      'The file could not be uploaded. Please check your connection and try again.');
  }
  const { error: insertError } = await supabase.from('library').insert({
    resource_title: input.title,
    description: input.description.trim() || 'No description available',
    category: input.category.trim() || 'REMEMBER BETTER',
    file_url: path,
    file_type: mimeType,
    created_by: input.userId,
  });
  if (insertError) {
    logger.error('Resource row insert failed', insertError);
    await supabase.storage.from('library_pdfs').remove([path]);
    throw new ResourceUploadError(
      'The file uploaded but the resource could not be saved. Please try again.');
  }
}
