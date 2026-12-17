// User-facing error text. Raw server errors can mention internal
// details (tables, policies, constraints, provider names) that must
// never reach the screen. Everything shown to the user goes through
// here and comes out as a short, plain sentence.

type ErrorLike = {
  message?: unknown;
  code?: unknown;
  status?: unknown;
} | null | undefined;

const INTERNAL_WORDS =
  /database|supabase|postgres|row[- ]level|rls|policy|policies|relation|column|constraint|duplicate key|unique violation|foreign key|trigger|schema|jwt|token|service_role|anon key|api key|function .* does not exist|permission denied for/i;

export function isInternalErrorText(text: string): boolean {
  return INTERNAL_WORDS.test(text);
}

function rawMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  const candidate = error as ErrorLike;
  return typeof candidate?.message === 'string' ? candidate.message : '';
}

function rawCode(error: unknown): string {
  const candidate = error as ErrorLike;
  return typeof candidate?.code === 'string' ? candidate.code : '';
}

/**
 * Turn any thrown/returned error into a clean message for the user.
 * Known situations get a specific plain sentence; everything else
 * falls back to the caller's message. The raw text is never returned.
 */
export function friendlyErrorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  const message = rawMessage(error).toLowerCase();
  const code = rawCode(error);
  const status = (error as ErrorLike)?.status;

  if (
    message.includes('already registered') ||
    message.includes('already exists') ||
    message.includes('user already') ||
    code === '23505'
  ) {
    return 'An account with these details already exists. Please sign in instead.';
  }
  if (
    message.includes('invalid login credentials') ||
    message.includes('invalid credentials') ||
    message.includes('user not found')
  ) {
    return 'Please check your details and try again.';
  }
  if (
    code === 'current_password_required' ||
    code === 'current_password_invalid' ||
    (message.includes('current password') &&
      (message.includes('incorrect') || message.includes('invalid') ||
        message.includes('wrong') || message.includes('required')))
  ) {
    return 'The current password is incorrect.';
  }
  if (code === 'insufficient_aal' || message.includes('aal2')) {
    return 'Please verify your authenticator code first, then try again.';
  }
  if (code === 'reauthentication_needed' || message.includes('reauthentication')) {
    return 'For security, please sign in again and then change your password.';
  }
  if (message.includes('email not confirmed')) {
    return 'Please verify your email first, then sign in.';
  }
  if (
    message.includes('captcha') ||
    message.includes('bot protection') ||
    message.includes('verification required')
  ) {
    return 'A security check is required right now. Please try again in a little while.';
  }
  if (message.includes('rate limit') || message.includes('too many') || status === 429) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  if (
    message.includes('password') &&
    (message.includes('weak') || message.includes('short') ||
      message.includes('at least') || message.includes('characters'))
  ) {
    return 'Please choose a stronger password and try again.';
  }
  if (
    message.includes('network') ||
    message.includes('fetch') ||
    message.includes('connection') ||
    message.includes('timeout') ||
    message.includes('offline')
  ) {
    return 'Please check your internet connection and try again.';
  }
  if (code === '42501' || message.includes('permission') || status === 403) {
    return 'You do not have permission to do this.';
  }
  if (status === 401 || message.includes('session') && message.includes('expired')) {
    return 'Your session has expired. Please sign in again.';
  }
  // "Database error saving new user" and every other internal detail
  // lands here: a calm, generic sentence with no inside information.
  return fallback;
}
