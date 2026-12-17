// Login self-heal: a signed-in account whose profile row is missing
// (signup trigger clash, half-finished delete, legacy account) used
// to dead-end at "could not load your profile" forever. Rebuild the
// row from the account's own signup metadata, exactly like the
// registration safety net, so the user can get in. Only ever writes
// the signed-in user's own row (RLS also enforces id = auth.uid()).

import { supabase } from '@/lib/supabase';
import { normalizeRole, type Role } from '@/lib/rbac';
import { facultyProfilePictureIndex, randomProfilePictureIndex } from '@/lib/profilePhotoStorage';

export type ProfileSeed = {
  id: string;
  email: string;
  name: string;
  username: string;
  type: Role;
  registration_number?: number;
  phone_number?: number;
  course?: string;
  date_of_birth?: string;
};

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function digits(value: unknown): number | undefined {
  const raw = typeof value === 'number' ? String(value) : text(value);
  return raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
}

function isoDob(value: unknown): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const dmy = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : undefined;
}

/** Build the profile row for a signed-in user from signup metadata. */
export function profileSeedFromUser(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): ProfileSeed | null {
  const email = text(user.email);
  if (!user.id || !email) return null;
  const meta = user.user_metadata ?? {};
  const seed: ProfileSeed = {
    id: user.id,
    email: email.toLowerCase(),
    name: text(meta.name) ?? 'User',
    username: text(meta.username) ?? `u_${user.id.slice(0, 8)}`,
    // Naya account hamesha STUDENT; peer/expert admin banata hai.
    type: 'STUDENT',
  };
  const reg = digits(meta.registration_number);
  if (reg !== undefined) seed.registration_number = reg;
  const phone = digits(meta.phone_number);
  if (phone !== undefined) seed.phone_number = phone;
  const course = text(meta.course);
  if (course) seed.course = course;
  const dob = isoDob(meta.date_of_birth);
  if (dob) seed.date_of_birth = dob;
  return seed;
}

/**
 * Make sure the signed-in user's profile row exists. Returns the
 * profile type when the row is there (already or just rebuilt),
 * otherwise null so the caller can show its retry screen.
 */
export async function ensureOwnProfile(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): Promise<Role | null> {
  const { data: existing, error } = await supabase
    .from('profiles')
    .select('type')
    .eq('id', user.id)
    .maybeSingle();
  if (!error && existing) return normalizeRole(existing.type);
  if (error) return null; // fetch failed: do not guess, caller retries

  const seed = profileSeedFromUser(user);
  if (!seed) return null;
  // Full seed first; on a clash (username/reg/phone taken by an old
  // row) fall back to the minimal row so login is never blocked.
  const full = await supabase
    .from('profiles')
    .upsert({ ...seed, profile_picture_index: facultyProfilePictureIndex(seed.course) }, { onConflict: 'id' })
    .select('type')
    .maybeSingle();
  if (!full.error && full.data) return normalizeRole(full.data.type) ?? seed.type;

  const minimal = await supabase
    .from('profiles')
    .upsert(
      { id: seed.id, email: seed.email, name: seed.name, username: `u_${seed.id.slice(0, 12)}`, type: seed.type, profile_picture_index: randomProfilePictureIndex() },
      { onConflict: 'id' },
    )
    .select('type')
    .maybeSingle();
  if (!minimal.error && minimal.data) return normalizeRole(minimal.data.type) ?? seed.type;
  return null;
}
