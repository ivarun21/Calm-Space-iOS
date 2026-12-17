// Role-based access control (RBAC) — one permission matrix for the
// whole app. Screens and hooks ask can(role, permission) instead of
// scattering `type === 'EXPERT'` checks, and the database repeats the
// same rules as RLS policies (20261215_rbac_mfa_integrity.sql), so the
// client matrix is a convenience, never the only barrier.
//
// Biba integrity levels live here too: each role has a level and a
// lower level may never modify data owned by a higher level
// ("no write up"), which stops a student account from editing or
// deleting expert/admin content even if a screen bug exposes the button.

export type Role = 'STUDENT' | 'PEER' | 'EXPERT' | 'ADMIN';

export const ROLES: readonly Role[] = ['STUDENT', 'PEER', 'EXPERT', 'ADMIN'];

export function normalizeRole(type: string | null | undefined): Role | null {
  const upper = (type ?? '').toUpperCase();
  return (ROLES as readonly string[]).includes(upper) ? (upper as Role) : null;
}

/** Biba integrity level: higher number = more trusted data/actions. */
export const INTEGRITY_LEVEL: Record<Role, number> = {
  STUDENT: 1,
  PEER: 2,
  EXPERT: 3,
  ADMIN: 4,
};

export type Permission =
  | 'mood:write'
  | 'journal:write'
  | 'community:post'
  | 'community:comment'
  | 'community:moderate' // delete/report-resolve other people's posts
  | 'booking:create' // book a session as a student
  | 'booking:approve' // approve/reject a booking made with you
  | 'schedule:manage' // own availability slots
  | 'announcement:publish'
  | 'announcement:manage-own'
  | 'chat:send'
  | 'sos:share-location'
  | 'sos:view-locations'
  | 'users:manage-roles'
  | 'users:view-all'
  | 'help:send'
  | 'help:read-all'
  | 'reports:review'
  | 'students:view' // expert/admin: student details on bookings
  | 'peers:view' // expert/admin: peer listener list (training)
  | 'announcement:manage-all'; // expert/admin edit/delete any announcement

const MATRIX: Record<Role, readonly Permission[]> = {
  STUDENT: [
    'mood:write', 'journal:write', 'community:post', 'community:comment',
    'booking:create', 'chat:send', 'sos:share-location', 'help:send',
  ],
  PEER: [
    'mood:write', 'journal:write', 'community:post', 'community:comment',
    'booking:create', 'booking:approve', 'schedule:manage',
    'chat:send', 'sos:share-location', 'help:send',
  ],
  EXPERT: [
    'community:post', 'community:comment', 'booking:approve',
    'schedule:manage', 'announcement:publish', 'announcement:manage-own',
    'announcement:manage-all', 'students:view', 'peers:view',
    'chat:send', 'sos:share-location', 'help:send',
  ],
  ADMIN: [
    'community:post', 'community:comment', 'community:moderate',
    'announcement:publish', 'announcement:manage-own',
    'announcement:manage-all', 'students:view', 'peers:view', 'chat:send',
    'sos:view-locations', 'users:manage-roles', 'users:view-all',
    'help:read-all', 'reports:review',
  ],
};

export function can(role: string | null | undefined, permission: Permission): boolean {
  const normalized = normalizeRole(role);
  return normalized !== null && MATRIX[normalized].includes(permission);
}

export function permissionsFor(role: string | null | undefined): readonly Permission[] {
  const normalized = normalizeRole(role);
  return normalized ? MATRIX[normalized] : [];
}

/**
 * Biba "no write up": an actor may modify data owned by their own level
 * or a lower level, never a higher one. Own data is always writable
 * (subject to the permission matrix above).
 */
export function canModifyOwnedBy(
  actorRole: string | null | undefined,
  ownerRole: string | null | undefined,
  isOwnData: boolean,
): boolean {
  if (isOwnData) return normalizeRole(actorRole) !== null;
  const actor = normalizeRole(actorRole);
  const owner = normalizeRole(ownerRole);
  if (!actor || !owner) return false;
  return INTEGRITY_LEVEL[actor] > INTEGRITY_LEVEL[owner];
}

/**
 * Biba "no read down" for sensitive operational data (SOS locations,
 * help inbox, reports): only the levels named for that data may read it,
 * regardless of what a screen tries to show.
 */
export function canReadSensitive(
  role: string | null | undefined,
  minimumRole: Role,
): boolean {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  return INTEGRITY_LEVEL[normalized] >= INTEGRITY_LEVEL[minimumRole];
}

/**
 * Level-wise authentication (Biba levels applied to sign-in strength):
 * student/peer accounts are everyday accounts (password, authenticator
 * optional); expert (faculty) and admin (technician / data monitor)
 * accounts hold other people's data, so the authenticator second
 * factor is the expected level for them and sensitive permissions
 * demand it. The root-layout MFA gate enforces the code whenever a
 * factor is enrolled; Settings prompts expert/admin to enrol.
 */
export const AUTH_LEVEL: Record<Role, number> = {
  STUDENT: 1,
  PEER: 2,
  EXPERT: 3,
  ADMIN: 4,
};

/** Permissions that need an aal2 (authenticator-verified) session. */
const SENSITIVE_PERMISSIONS: readonly Permission[] = [
  'sos:view-locations', 'help:read-all', 'reports:review',
  'users:manage-roles', 'users:view-all', 'community:moderate',
];

export function mfaExpectedForRole(role: string | null | undefined): boolean {
  const normalized = normalizeRole(role);
  return normalized !== null && AUTH_LEVEL[normalized] >= AUTH_LEVEL.EXPERT;
}

export function permissionNeedsMfa(permission: Permission): boolean {
  return SENSITIVE_PERMISSIONS.includes(permission);
}

/** True when the session assurance meets the permission's level. */
export function meetsAuthLevel(
  permission: Permission,
  currentLevel: string | null | undefined,
): boolean {
  if (!permissionNeedsMfa(permission)) return true;
  return currentLevel === 'aal2';
}
