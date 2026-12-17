// Account-deletion error wording: say what actually went wrong
// instead of one generic connection message for every failure.

export type DeletionFailure = 'service-unavailable' | 'network' | 'unknown';

/** True when the delete-user-auth Edge Function is simply not there. */
export function isDeletionServiceMissing(
  status: number | null | undefined,
  code: string | null | undefined,
): boolean {
  return status === 404 || code === 'PGRST202' || code === '42883';
}

export function deletionFailureMessage(failure: DeletionFailure): string {
  switch (failure) {
    case 'service-unavailable':
      return 'Account deletion is not available right now. Please try again later or contact the university help desk.';
    case 'network':
      return 'Your account could not be deleted. Please check your connection and try again.';
    default:
      return 'Your account could not be deleted. Please try again.';
  }
}

/**
 * True when, after a delete call that reported an error, the server
 * says the session's user no longer exists — the deletion actually
 * committed and only the response was lost. Network failures and
 * other statuses never count: the account may still be there.
 */
export function isAccountGoneAfterDelete(
  status: number | null | undefined,
  hasUser: boolean,
): boolean {
  return !hasUser && (status === 401 || status === 403 || status === 404);
}

/** Re-auth failure wording: wrong password vs everything else. */
export function reauthFailureMessage(code: string | null | undefined): string {
  if (code === 'invalid_credentials') {
    return 'That password does not match this account. Enter your account password to delete your account.';
  }
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  return 'We could not verify your password. Please check your connection and try again.';
}
