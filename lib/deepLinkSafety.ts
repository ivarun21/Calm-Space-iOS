// Deep-link validation: only known routes/params pass, the rest fall back
// home. Stops other apps opening admin screens or smuggling tokens.
//
// One exception: Supabase password-recovery links must reach the reset
// screen with their credentials intact, or the reset can never complete.
// Recovery credentials (fragment access_token/refresh_token with
// type=recovery, or a PKCE ?code=) are forwarded ONLY when the target
// route is exactly /reset-password and only in the shapes Supabase
// issues. On every other route they are stripped. The reset screen
// exchanges them for a session and signs out on cancel/success.

const ALLOWED_PREFIXES = [
  'help',
  'reset-password',
  'settings',
  'student-register',
  'term',
  'admin',
  'expert',
  'student',
] as const;

// Params the app actually reads, with the only shapes they may take.
const ALLOWED_PARAMS: Record<string, RegExp> = {
  // Password-recovery links carry type=recovery.
  type: /^recovery$/,
  // Registration numbers / ids are short alphanumeric codes.
  registration: /^[A-Za-z0-9-]{1,32}$/,
  studentId: /^[A-Za-z0-9-]{1,64}$/,
};

// Supabase access tokens are JWTs (three base64url segments); refresh
// tokens and PKCE codes are opaque base64url-ish strings.
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{8,512}$/;

function parseParams(raw: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const pair of raw.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const key = pair.slice(0, eq);
    let value: string;
    try {
      value = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
    } catch {
      continue; // malformed percent-encoding: drop param, keep route
    }
    if (!params.has(key)) params.set(key, value);
  }
  return params;
}

export function sanitizeDeepLinkPath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string') return '/';

  let path = rawPath.trim();

  // Full URL form (calmspace://student/... or https://...): keep only
  // the pathname + query, never trust scheme/host from the sender.
  const schemeMatch = path.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(.*)$/);
  if (schemeMatch) {
    const rest = schemeMatch[1];
    const slash = rest.indexOf('/');
    // calmspace://student/home -> host is actually the first segment.
    path = slash === -1 ? `/${rest}` : `/${rest.slice(0, slash)}${rest.slice(slash)}`;
  }

  // Reject backslashes / traversal tricks outright (checked before the
  // fragment split so a smuggled ".." in the fragment also fails).
  if (path.includes('\\') || path.includes('..')) return '/';

  const hashIndex = path.indexOf('#');
  const fragment = hashIndex === -1 ? '' : path.slice(hashIndex + 1);
  const beforeFragment = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const [pathname, queryString = ''] = beforeFragment.split('?');
  const segments = pathname.split('/').filter(Boolean);

  if (segments.length === 0) return '/';
  if (!(ALLOWED_PREFIXES as readonly string[]).includes(segments[0])) {
    return '/';
  }
  // Every segment must be a plain route word (no encoded payloads).
  if (!segments.every((segment) => /^[A-Za-z0-9-_()]+$/.test(segment))) {
    return '/';
  }

  const queryParams = parseParams(queryString);
  const keptParams: string[] = [];
  for (const [key, value] of queryParams) {
    const pattern = ALLOWED_PARAMS[key];
    if (pattern && pattern.test(value)) {
      keptParams.push(`${key}=${encodeURIComponent(value)}`);
    }
  }

  const isResetRoute = segments.length === 1 && segments[0] === 'reset-password';
  if (isResetRoute) {
    // Implicit-flow recovery: #access_token=...&refresh_token=...&type=recovery.
    // Forward as query params (Expo Router does not surface fragments),
    // only as a complete, well-shaped recovery credential set.
    const fragmentParams = parseParams(fragment);
    const accessToken = fragmentParams.get('access_token');
    const refreshToken = fragmentParams.get('refresh_token');
    if (
      fragmentParams.get('type') === 'recovery' &&
      accessToken && JWT_PATTERN.test(accessToken) &&
      refreshToken && OPAQUE_TOKEN_PATTERN.test(refreshToken)
    ) {
      if (!queryParams.has('type')) keptParams.push('type=recovery');
      keptParams.push(`access_token=${encodeURIComponent(accessToken)}`);
      keptParams.push(`refresh_token=${encodeURIComponent(refreshToken)}`);
    } else {
      // PKCE recovery: ?code=... on the reset route only.
      const code = queryParams.get('code');
      if (code && OPAQUE_TOKEN_PATTERN.test(code)) {
        keptParams.push(`code=${encodeURIComponent(code)}`);
      }
    }
  }

  const cleanPath = `/${segments.join('/')}`;
  return keptParams.length ? `${cleanPath}?${keptParams.join('&')}` : cleanPath;
}
