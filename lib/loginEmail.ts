import { supabase } from '@/lib/supabase';

// Registration number -> login email via get_login_email RPC (no anonymous
// profile reads). Direct-select fallback only works while anon can still
// read profiles; once RLS blocks it the fallback returns an empty result
// with no error, which must be reported as lookupFailed (service not set
// up yet) rather than "wrong credentials" — device test showed the right
// password being rejected with a generic message for exactly this reason.
export async function resolveLoginEmail(
  registrationNumber: string,
): Promise<{ email: string | null; lookupFailed: boolean }> {
  const reg = registrationNumber.trim();
  if (!/^\d+$/.test(reg)) return { email: null, lookupFailed: false };

  const { data, error } = await supabase.rpc('get_login_email', {
    reg_to_check: Number(reg),
  });
  if (!error) {
    return {
      email: typeof data === 'string' && data ? data : null,
      lookupFailed: false,
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('email')
    .eq('registration_number', reg)
    .maybeSingle();
  if (profileError || !profile?.email) {
    return { email: null, lookupFailed: true };
  }
  return { email: profile.email, lookupFailed: false };
}
