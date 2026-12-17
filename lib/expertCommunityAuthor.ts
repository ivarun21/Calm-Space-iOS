import { supabase } from '@/lib/supabase';
import { facultyLabel } from '@/constants/courses';

// Expert community only: the expert sees who posted, with full details.
// Student/peer community stays anonymous and never uses this helper.

export interface AuthorDetails {
  id: string;
  name: string | null;
  username: string | null;
  type: string | null;
  registration_number: number | string | null;
  email: string | null;
  phone_number: number | string | null;
  course: string | null;
  bio: string | null;
  profile_picture_index: number | null;
}

export const AUTHOR_DETAIL_COLUMNS =
  'id, name, username, type, registration_number, email, phone_number, course, bio, profile_picture_index';

export function authorRoleLabel(type: string | null | undefined): string {
  switch ((type ?? '').toUpperCase()) {
    case 'STUDENT': return 'Student';
    case 'PEER': return 'Peer Listener';
    case 'EXPERT': return 'Expert';
    case 'ADMIN': return 'Admin';
    default: return 'User';
  }
}

export interface AuthorDetailRow { label: string; value: string }

// Only details that actually exist are shown — no empty rows, no raw errors.
export function authorDetailRows(details: AuthorDetails | null): AuthorDetailRow[] {
  if (!details) return [];
  const text = (value: unknown) => {
    const out = value === null || value === undefined ? '' : String(value).trim();
    return out;
  };
  const rows: AuthorDetailRow[] = [
    { label: 'Name', value: text(details.name) },
    { label: 'Type', value: details.type ? authorRoleLabel(details.type) : '' },
    { label: 'Registration No.', value: text(details.registration_number) },
    { label: 'Phone', value: text(details.phone_number) },
    { label: 'Email', value: text(details.email) },
    { label: 'Faculty', value: text(facultyLabel(details.course) || details.course) },
    { label: 'Username', value: text(details.username) },
    { label: 'Bio', value: text(details.bio) },
  ];
  return rows.filter(row => row.value.length > 0);
}

/** Full author profile for the expert popup. Null when unavailable. */
export async function fetchAuthorDetails(
  authorId: string,
  client: any = supabase,
): Promise<AuthorDetails | null> {
  if (!authorId) return null;
  try {
    const { data, error } = await client
      .from('profiles')
      .select(AUTHOR_DETAIL_COLUMNS)
      .eq('id', authorId)
      .maybeSingle();
    if (error || !data) return null;
    return data as AuthorDetails;
  } catch {
    return null;
  }
}
