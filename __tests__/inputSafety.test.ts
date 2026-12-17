import {
  INPUT_LIMITS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  sanitizeFreeText,
  validateNewPassword,
} from '@/lib/inputSafety';

describe('validateNewPassword', () => {
  it('accepts a strong password', () => {
    expect(validateNewPassword('CalmSpace@2026')).toEqual({ ok: true });
  });

  it('rejects passwords shorter than the minimum', () => {
    const result = validateNewPassword('Ab1@xyz');
    expect(result.ok).toBe(false);
  });

  it('rejects passwords longer than the bcrypt-safe maximum', () => {
    const long = `Aa1@${'x'.repeat(PASSWORD_MAX_LENGTH)}`;
    expect(validateNewPassword(long).ok).toBe(false);
  });

  it('requires letters, numbers, and a special character', () => {
    expect(validateNewPassword('onlyletters').ok).toBe(false);
    expect(validateNewPassword('12345678').ok).toBe(false);
    expect(validateNewPassword('letters123').ok).toBe(false);
    expect(validateNewPassword('letters@#').ok).toBe(false);
  });

  it('handles empty and non-string input', () => {
    expect(validateNewPassword('').ok).toBe(false);
    // @ts-expect-error runtime guard
    expect(validateNewPassword(undefined).ok).toBe(false);
  });

  it('keeps policy constants consistent with input caps', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(INPUT_LIMITS.newPassword).toBe(PASSWORD_MAX_LENGTH);
    // Existing-password fields must never lock out current users.
    expect(INPUT_LIMITS.existingPassword).toBeGreaterThan(PASSWORD_MAX_LENGTH);
  });
});

describe('sanitizeFreeText', () => {
  it('trims and caps text', () => {
    expect(sanitizeFreeText('  hello world  ', 5)).toBe('hello');
  });

  it('returns empty string for non-string input', () => {
    // @ts-expect-error runtime guard
    expect(sanitizeFreeText(null, 10)).toBe('');
  });
});
