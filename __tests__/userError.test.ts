import { friendlyErrorMessage, isInternalErrorText } from '../lib/userError';

describe('friendlyErrorMessage', () => {
  it('never shows the registration database error', () => {
    const message = friendlyErrorMessage(
      { message: 'Database error saving new user' },
      'We could not create your account. Please try again.',
    );
    expect(message).toBe('We could not create your account. Please try again.');
    expect(isInternalErrorText(message)).toBe(false);
  });

  it('hides policy, table and constraint details', () => {
    for (const raw of [
      'new row violates row-level security policy for table "help"',
      'duplicate key value violates unique constraint "profiles_username_key"',
      'relation "public.profiles" does not exist',
      'permission denied for table profiles',
    ]) {
      const message = friendlyErrorMessage({ message: raw }, 'Please try again.');
      expect(isInternalErrorText(message)).toBe(false);
    }
  });

  it('maps known situations to plain sentences', () => {
    expect(friendlyErrorMessage({ message: 'User already registered' })).toContain('already exists');
    expect(friendlyErrorMessage({ message: 'Invalid login credentials' })).toContain('check your details');
    expect(friendlyErrorMessage({ message: 'Failed to fetch' })).toContain('internet connection');
    expect(friendlyErrorMessage({ message: 'captcha verification required' })).toContain('security check');
    expect(friendlyErrorMessage({ status: 429, message: 'rate limit' })).toContain('Too many attempts');
  });

  it('uses the fallback for unknown and empty errors', () => {
    expect(friendlyErrorMessage(null, 'Try again later.')).toBe('Try again later.');
    expect(friendlyErrorMessage(undefined)).toBe('Something went wrong. Please try again.');
    expect(friendlyErrorMessage({ message: 'weird internal boom' }, 'Try again later.')).toBe('Try again later.');
  });
});
