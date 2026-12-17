// Pure navigation-guard decisions for the root layout, testable without
// React Native. The layout supplies the current route segments, session
// state and the signed-in user's profile type; this decides whether the
// route may render, must wait for the role check, or must bounce to login.

import { normalizeRole } from './rbac';

export type ProtectedArea = 'student' | 'expert' | 'admin';

const PROTECTED_AREAS: readonly string[] = ['student', 'expert', 'admin'];

/** Profile type -> the only route area that role may open. */
export function areaForProfileType(type: string | null | undefined): ProtectedArea | null {
  switch (normalizeRole(type)) {
    case 'STUDENT':
    case 'PEER':
      return 'student';
    case 'EXPERT':
      return 'expert';
    case 'ADMIN':
      return 'admin';
    default:
      return null;
  }
}

/**
 * The protected area a route belongs to, or null for public routes
 * (login, register, reset-password, help, terms, privacy). Route groups
 * like "(public)"/"(home)" never name an area themselves.
 */
export function protectedAreaForSegments(
  segments: readonly string[],
): ProtectedArea | null {
  const first = segments.find((segment) => !segment.startsWith('('));
  return first && PROTECTED_AREAS.includes(first)
    ? (first as ProtectedArea)
    : null;
}

/**
 * How long a login redirect for the same route+user is deduplicated.
 * Long enough to stop the login screen and guard bouncing each other
 * in a blink loop, short enough that returning to the same protected
 * route later redirects again instead of sitting on the loader
 * forever (the old never-cleared redirect ref did exactly that).
 */
export const LOGIN_REDIRECT_DEDUPE_MS = 2000;

/** Milliseconds to wait before re-issuing a login redirect, 0 = now. */
export function loginRedirectWaitMs(
  last: { key: string; at: number } | null,
  key: string,
  now: number,
): number {
  if (!last || last.key !== key) return 0;
  return Math.max(0, LOGIN_REDIRECT_DEDUPE_MS - (now - last.at));
}

export type GuardDecision =
  | { action: 'allow' }
  | { action: 'wait' } // session/role still resolving: render a loader
  | { action: 'redirect-login' }
  | { action: 'role-error' }; // role fetch failed: show retry, never guess

export function decideNavigationGuard(input: {
  segments: readonly string[];
  sessionLoading: boolean;
  hasSession: boolean;
  /** undefined = not fetched yet for this user; null = fetched, no/unknown type. */
  profileType: string | null | undefined;
  roleFetchFailed: boolean;
}): GuardDecision {
  const area = protectedAreaForSegments(input.segments);
  // Public routes (login/register/reset/...) always render, including for
  // a signed-in or recovery session.
  if (!area) return { action: 'allow' };

  if (input.sessionLoading) return { action: 'wait' };
  if (!input.hasSession) return { action: 'redirect-login' };
  if (input.roleFetchFailed) return { action: 'role-error' };
  if (input.profileType === undefined) return { action: 'wait' };

  // Role mismatch (or an unknown/missing profile type) goes back to login,
  // which re-routes by verified type. Never default into an area.
  return areaForProfileType(input.profileType) === area
    ? { action: 'allow' }
    : { action: 'redirect-login' };
}
