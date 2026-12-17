// Change password without destroying the current session.
//
// The old flow called signInWithPassword() to verify the current
// password and then updateUser(). A fresh password sign-in replaces
// the session with an aal1 session, so anyone who had verified an
// authenticator (aal2) was downgraded mid-flow and the password
// update was then rejected as an expired/invalid session. It also
// failed whenever the project requires the current password on the
// update itself. Passing current_password to updateUser() verifies
// the old password server-side and keeps the existing session.

export interface ChangePasswordAuth {
  getSession(): Promise<{ data: { session: { expires_at?: number } | null }; error: unknown }>;
  refreshSession(): Promise<{ data: { session: unknown }; error: unknown }>;
  updateUser(attributes: {
    password: string;
    current_password: string;
  }): Promise<{ data: unknown; error: unknown }>;
}

export async function changePasswordWithCurrent(
  auth: ChangePasswordAuth,
  currentPassword: string,
  newPassword: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ error: unknown }> {
  // A genuinely expired access token is refreshed first; only if the
  // refresh also fails is the session really gone.
  const { data } = await auth.getSession();
  const expiresAt = data.session?.expires_at;
  if (!data.session || (typeof expiresAt === 'number' && expiresAt <= nowSeconds)) {
    const refreshed = await auth.refreshSession();
    if (refreshed.error || !refreshed.data.session) {
      return {
        error: refreshed.error ?? { message: 'session expired', status: 401 },
      };
    }
  }

  const { error } = await auth.updateUser({
    password: newPassword,
    current_password: currentPassword,
  });
  return { error: error ?? null };
}
