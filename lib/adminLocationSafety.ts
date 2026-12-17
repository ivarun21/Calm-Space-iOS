/** Client-side location guards; the database must still enforce ADMIN-only RLS. */
export function isAuthorizedAdminLocationViewer(
  signedInUserId: string | null | undefined,
  profile: { id?: unknown; type?: unknown } | null | undefined,
): boolean {
  return Boolean(signedInUserId && profile?.id === signedInUserId && profile?.type === 'ADMIN');
}

export function isValidLocationCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export function isConfirmedLocationDeactivation(
  row: { id?: unknown; status?: unknown } | null | undefined,
  requestedId: number | string,
): boolean {
  return Boolean(row && String(requestedId).length > 0 &&
    String(row.id) === String(requestedId) && row?.status === 'inactive');
}

export interface NormalizedStudentLocation {
  id: string;
  student_reg: string;
  student_name: string;
  latitude: number;
  longitude: number;
  address: string | null;
  shared_at: string;
  is_emergency: boolean;
  status: 'active' | 'inactive';
}

function toCoordinate(value: unknown): number {
  // PostgREST may serialize numeric columns as strings; Number(null) is 0,
  // which would silently place a student at 0,0, so reject non-numerics.
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim()) return Number(value);
  return NaN;
}

/**
 * Normalize a student_locations row (fetch or realtime payload) so string
 * ids/coordinates and missing fields can never crash the admin screen
 * (e.g. latitude.toFixed on a string). Returns null for rows without an id.
 */
export function normalizeStudentLocation(row: unknown): NormalizedStudentLocation | null {
  if (!row || typeof row !== 'object') return null;
  const candidate = row as Record<string, unknown>;
  const id = candidate.id;
  if ((typeof id !== 'number' && typeof id !== 'string') || String(id).length === 0) {
    return null;
  }
  return {
    id: String(id),
    student_reg: candidate.student_reg === null || candidate.student_reg === undefined
      ? 'N/A' : String(candidate.student_reg),
    student_name: typeof candidate.student_name === 'string' && candidate.student_name.trim()
      ? candidate.student_name : 'Unknown student',
    latitude: toCoordinate(candidate.latitude),
    longitude: toCoordinate(candidate.longitude),
    address: typeof candidate.address === 'string' && candidate.address.trim()
      ? candidate.address : null,
    shared_at: typeof candidate.shared_at === 'string' ? candidate.shared_at : '',
    is_emergency: candidate.is_emergency === true,
    status: candidate.status === 'active' ? 'active' : 'inactive',
  };
}
