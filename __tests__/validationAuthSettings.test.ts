// Input-validation audit for auth + settings screens: the central
// validators reject the weak shapes, and the screens actually call
// them (source asserts, since these are React Native screens).
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  validateDateOfBirth,
  validateEmail,
  validateEnum,
  validateName,
  validatePhone,
  validateRegistrationNumber,
  validateText,
} from '../lib/validation';
import { INPUT_LIMITS } from '../lib/inputSafety';

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('validators used by auth/settings reject weak input', () => {
  it('name: empty, whitespace-only, digits, symbols and oversized rejected', () => {
    for (const bad of ['', '   ', 'A', '12345', 'Varun!!!', 'x'.repeat(INPUT_LIMITS.name + 1)]) {
      expect(validateName(bad).ok).toBe(false);
    }
    expect(validateName('  Varun Kumar ')).toEqual({ ok: true, value: 'Varun Kumar' });
  });

  it('email: inner spaces, missing/short TLD and oversized rejected', () => {
    for (const bad of ['', '  ', 'a b@c.com', 'a@c', 'a@c.x', 'not-an-email', `${'a'.repeat(250)}@c.com`]) {
      expect(validateEmail(bad).ok).toBe(false);
    }
    expect(validateEmail(' Student@Example.COM ')).toEqual({
      ok: true,
      value: 'student@example.com',
    });
  });

  it('phone: text, 0-5 start, short/long rejected; +91 normalized', () => {
    for (const bad of ['', 'abcdefghij', '1234567890', '5876543210', '987654321', '98765432109']) {
      expect(validatePhone(bad).ok).toBe(false);
    }
    expect(validatePhone('+91 98765-43210')).toEqual({ ok: true, value: '9876543210' });
    expect(validatePhone('919876543210')).toEqual({ ok: true, value: '9876543210' });
  });

  it('registration number: spaces/symbols/oversized rejected', () => {
    for (const bad of ['', '   ', '2413 02259', '2413@259', '1'.repeat(INPUT_LIMITS.registrationNumber + 1)]) {
      expect(validateRegistrationNumber(bad).ok).toBe(false);
    }
    expect(validateRegistrationNumber(' 241302259 ')).toEqual({ ok: true, value: '241302259' });
  });

  it('date of birth: impossible, future, under-16 and over-100 rejected', () => {
    const now = new Date('2026-12-16T00:00:00Z');
    for (const bad of ['', '31/02/2004', '2004-02-31', '2027-01-01', '2020-01-01', '1900-01-01']) {
      expect(validateDateOfBirth(bad, now).ok).toBe(false);
    }
    expect(validateDateOfBirth('2004-12-14', now).ok).toBe(true);
  });

  it('bio text: control characters and oversized rejected, empty allowed', () => {
    const opts = { label: 'Bio', maxLength: 300, required: false } as const;
    expect(validateText('hello\u0007world', opts).ok).toBe(false);
    expect(validateText('x'.repeat(301), opts).ok).toBe(false);
    expect(validateText('   ', opts)).toEqual({ ok: true, value: '' });
    expect(validateText('  short bio  ', opts)).toEqual({ ok: true, value: 'short bio' });
  });

  it('course enum: only offered faculty keys pass', () => {
    const keys = ['ENGINEERING_TECHNOLOGY', 'LAW'] as const;
    expect(validateEnum('LAW', keys, 'Course').ok).toBe(true);
    expect(validateEnum('', keys, 'Course').ok).toBe(false);
    expect(validateEnum('HACKED', keys, 'Course').ok).toBe(false);
  });
});

describe('auth/settings screens wire the validators in', () => {
  it('login validates email vs registration number before any lookup', () => {
    const src = read('src/features/auth/screens/LoginScreen.tsx');
    expect(src).toContain('validateEmail');
    expect(src).toContain('validateRegistrationNumber');
    expect(src).toContain('parseLoginInput');
    // The old loose inline regex let inner-space/symbol input through.
    expect(src).not.toContain('emailRegex');
  });

  it('register validates every field locally before uniqueness checks', () => {
    const src = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    for (const fn of [
      'validateName', 'validateEmail', 'validatePhone',
      'validateRegistrationNumber', 'validateEnum', 'validateDateOfBirth',
      'validateNewPassword',
    ]) {
      expect(src).toContain(fn);
    }
    // Local DOB validation must come before the network checks.
    expect(src.indexOf('validateDateOfBirth')).toBeLessThan(src.indexOf('await checkPhoneExists'));
    // Normalized values are what gets stored.
    expect(src).toContain('validated.email');
    expect(src).toContain('validated.dobIso');
  });

  it('account settings validates changed phone and bio centrally', () => {
    const src = read('components/settings/AccountSettingsSection.tsx');
    expect(src).toContain('validatePhone(phone)');
    expect(src).toContain('validateText(bio');
  });

  it('delete gate normalizes typed DELETE and caps the password field', () => {
    const src = read('components/settings/DeleteAccountGate.tsx');
    expect(src).toContain('toUpperCase()');
    expect(src).toContain('maxLength={INPUT_LIMITS.existingPassword}');
    expect(src).toContain('password.trim().length > 0');
  });

  it('mfa settings caps the password and ignores whitespace-only passwords', () => {
    const src = read('components/settings/MfaSettingsSection.tsx');
    expect(src).toContain('maxLength={INPUT_LIMITS.existingPassword}');
    expect(src).toContain('!password.trim()');
    // Code fields stay digits-only, exactly 6.
    expect(src).toContain("replace(/\\D/g, '').slice(0, 6)");
  });

  it('change-password screens treat a whitespace-only current password as empty', () => {
    for (const rel of [
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
      'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
      'src/features/student/screens/StudentChangePasswordScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('if (!password.trim())');
      expect(src).toContain('validateNewPassword(newPassword)');
      expect(src).toContain('maxLength={INPUT_LIMITS.existingPassword}');
      expect(src).toContain('maxLength={INPUT_LIMITS.newPassword}');
    }
  });

  it('every TextInput in scope carries a maxLength', () => {
    for (const rel of [
      'src/features/auth/screens/LoginScreen.tsx',
      'src/features/auth/screens/ResetPasswordScreen.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'components/settings/AccountSettingsSection.tsx',
      'components/settings/DeleteAccountGate.tsx',
      'components/settings/MfaSettingsSection.tsx',
      'components/settings/PasskeySettingsSection.tsx',
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
      'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
      'src/features/student/screens/StudentChangePasswordScreen.tsx',
    ]) {
      const src = read(rel);
      const inputs = (src.match(/<TextInput(?=\n|\s+[a-zA-Z])/g) ?? []).length;
      const caps = (src.match(/maxLength=/g) ?? []).length;
      expect(caps).toBeGreaterThanOrEqual(inputs);
    }
  });

  it('no raw server error message is shown to the user in scope', () => {
    for (const rel of [
      'src/features/auth/screens/LoginScreen.tsx',
      'src/features/auth/screens/ResetPasswordScreen.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'components/settings/AccountSettingsSection.tsx',
      'components/settings/DeleteAccountGate.tsx',
      'components/settings/MfaSettingsSection.tsx',
      'components/settings/PasskeySettingsSection.tsx',
    ]) {
      const src = read(rel);
      expect(src).not.toMatch(/Alert\.alert\([^)]*\b(error|err|e)\.message/);
      expect(src).not.toMatch(/text1:\s*(error|err|e)\.message/);
      expect(src).not.toMatch(/text2:\s*(error|err|e)\.message/);
    }
  });
});
