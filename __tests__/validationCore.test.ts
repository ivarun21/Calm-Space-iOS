import {
  validateChatMessage,
  validateCoordinates,
  validateEmail,
  validateName,
  validatePhone,
  validateRegistrationNumber,
  validateText,
  validateTimeOfDay,
  validateTotpCode,
} from '../lib/validation';
import { validateNewPassword } from '../lib/inputSafety';

describe('central validators reject weak input', () => {
  it('text: empty, whitespace, oversized, control and bidi characters', () => {
    expect(validateText('', { label: 'Note', maxLength: 10 }).ok).toBe(false);
    expect(validateText('   ', { label: 'Note', maxLength: 10 }).ok).toBe(false);
    expect(validateText('x'.repeat(11), { label: 'Note', maxLength: 10 }).ok).toBe(false);
    expect(validateText('a\u0007b', { label: 'Note', maxLength: 10 }).ok).toBe(false);
    expect(validateText('a\u202Eb', { label: 'Note', maxLength: 10 }).ok).toBe(false);
    expect(validateChatMessage('  hello  ')).toEqual({ ok: true, value: 'hello' });
  });

  it('email: malformed shapes rejected, normal accepted', () => {
    for (const bad of ['', 'plain', 'a@b', 'a..b@c.com', '.a@c.com', 'a@c..com', 'a b@c.com', 'a@-c.com']) {
      expect(validateEmail(bad).ok).toBe(false);
    }
    expect(validateEmail(' Student.Name+1@SGTUniversity.org ')).toEqual({
      ok: true,
      value: 'student.name+1@sgtuniversity.org',
    });
  });

  it('phone: text, short, landline-style and oversized rejected', () => {
    for (const bad of ['', 'abcdefghij', '1234567890', '987654321', '98765432109', '+91 12345']) {
      expect(validatePhone(bad).ok).toBe(false);
    }
    expect(validatePhone('+91 98765-43210')).toEqual({ ok: true, value: '9876543210' });
  });

  it('name and registration number: symbols-only rejected', () => {
    expect(validateName('123').ok).toBe(false);
    expect(validateName('A').ok).toBe(false);
    expect(validateName("Mary-Jane O'Neil").ok).toBe(true);
    expect(validateRegistrationNumber('---').ok).toBe(false);
    expect(validateRegistrationNumber('2413 02262').ok).toBe(false);
    expect(validateRegistrationNumber('241302262').ok).toBe(true);
  });

  it('totp, coordinates and time: empty/text never becomes zero', () => {
    expect(validateTotpCode('12345a').ok).toBe(false);
    expect(validateTotpCode('123 456')).toEqual({ ok: true, value: '123456' });
    expect(validateCoordinates(null, 77.2).ok).toBe(false);
    expect(validateCoordinates('', '').ok).toBe(false);
    expect(validateCoordinates(true, 77.2).ok).toBe(false);
    expect(validateCoordinates('28.6', '77.2').ok).toBe(true);
    expect(validateTimeOfDay('', 30).ok).toBe(false);
    expect(validateTimeOfDay(null, null).ok).toBe(false);
    expect(validateTimeOfDay('9', '05')).toEqual({ ok: true, hour: 9, minute: 5 });
    expect(validateTimeOfDay(9.5, 0).ok).toBe(false);
  });

  it('password: multibyte tail beyond 72 bytes rejected', () => {
    expect(validateNewPassword('Abcdef1!').ok).toBe(true);
    expect(validateNewPassword('short1!').ok).toBe(false);
    expect(validateNewPassword('A1!' + 'é'.repeat(40)).ok).toBe(false);
  });
});
