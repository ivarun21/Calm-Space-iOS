import { supabase } from '@/lib/supabase';

// Public profile fields only — email/phone/DOB excluded. Prefers the
// public_profiles view, falls back to the same columns on profiles.
export const PUBLIC_PROFILE_COLUMNS =
  'id, name, username, type, registration_number, course, profile_picture_index, bio';

export interface PublicProfile {
  id: string;
  name: string | null;
  username: string | null;
  type: string | null;
  registration_number: number | string | null;
  course: string | null;
  profile_picture_index: number | null;
  bio?: string | null;
}

type QueryResult = { data: any; error: any };

async function withFallback(
  run: (source: 'public_profiles' | 'profiles') => PromiseLike<QueryResult>,
): Promise<QueryResult> {
  const first = await run('public_profiles');
  if (!first.error) return first;
  return run('profiles');
}

export async function fetchPublicProfilesByIds(
  ids: string[],
  client: any = supabase,
): Promise<{ data: PublicProfile[]; error: any }> {
  if (ids.length === 0) return { data: [], error: null };
  const { data, error } = await withFallback((source) =>
    client.from(source).select(PUBLIC_PROFILE_COLUMNS).in('id', ids),
  );
  return { data: (data ?? []) as PublicProfile[], error };
}

export async function fetchPublicProfileByRegistration(
  registrationNumber: number | string,
  client: any = supabase,
): Promise<{ data: PublicProfile | null; error: any }> {
  const { data, error } = await withFallback((source) =>
    client
      .from(source)
      .select(PUBLIC_PROFILE_COLUMNS)
      .eq('registration_number', registrationNumber)
      .maybeSingle(),
  );
  return { data: (data ?? null) as PublicProfile | null, error };
}

export const PUBLIC_STUDENT_SEARCH_LIMIT = 50;
export const PUBLIC_PEOPLE_SEARCH_LIMIT = 30;
// Search results show only name, role and photo. Registration number is
// used as a lookup key on the server and is never returned for display.
export const PEOPLE_SEARCH_COLUMNS = 'id, name, type, profile_picture_index';

export interface PeopleSearchProfile {
  id: string;
  name: string | null;
  type: string | null;
  profile_picture_index: number | null;
}

function cleanSearchTerm(searchTerm: string): string {
  // Strip PostgREST filter syntax so a search term cannot alter the query.
  return (typeof searchTerm === 'string' ? searchTerm : '')
    .trim()
    .replace(/[,()*%\\]/g, '');
}

export async function searchPublicProfiles(
  searchTerm: string,
  client: any = supabase,
): Promise<{ data: PeopleSearchProfile[]; error: any }> {
  const term = cleanSearchTerm(searchTerm);
  // Require a real term: an empty/short search must not list everyone.
  if (term.length < 2) return { data: [], error: null };
  const isNumeric = /^\d+$/.test(term);
  const { data, error } = await withFallback((source) => {
    const base = client.from(source).select(PEOPLE_SEARCH_COLUMNS);
    // Name or registration only — never email/phone, so the directory
    // cannot be used to harvest private contact details.
    const filtered = isNumeric
      ? base.eq('registration_number', term)
      : base.ilike('name', `%${term}%`);
    return filtered.limit(PUBLIC_PEOPLE_SEARCH_LIMIT);
  });
  return { data: (data ?? []) as PeopleSearchProfile[], error };
}

export async function searchPublicStudents(
  searchTerm: string,
  client: any = supabase,
): Promise<{ data: PublicProfile[]; error: any }> {
  const term = cleanSearchTerm(searchTerm);
  // An empty term would become ilike '%%' and return every student.
  if (!term) return { data: [], error: null };
  const isNumeric = /^\d+$/.test(term);
  const { data, error } = await withFallback((source) => {
    const base = client
      .from(source)
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('type', ['STUDENT', 'PEER']);
    const filtered = isNumeric
      ? base.eq('registration_number', term)
      : base.or(`name.ilike.%${term}%,username.ilike.%${term}%`);
    return filtered.limit(PUBLIC_STUDENT_SEARCH_LIMIT);
  });
  return { data: (data ?? []) as PublicProfile[], error };
}

// Full profiles for admin: admin RPC first, direct read as fallback.
export async function fetchAdminProfileList(
  client: any = supabase,
): Promise<{ data: any[]; error: any }> {
  const rpc = await client.rpc('admin_list_profiles');
  if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0) {
    return { data: rpc.data, error: null };
  }
  const { data, error } = await client
    .from('profiles')
    .select('id, name, username, type, registration_number, email, course, phone_number, date_of_birth, profile_picture_index, bio');
  return { data: data ?? [], error };
}
