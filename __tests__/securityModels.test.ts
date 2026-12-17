// Input validation + RBAC + Clark-Wilson + Biba + MFA gate decisions.
import {
  validateAnnouncement, validateChatMessage, validateCoordinates,
  validateDateOfBirth, validateEmail, validateHexColor, validateName,
  validatePhone, validateRegistrationNumber, validateText, validateTimeOfDay,
  validateTotpCode, validateUuid,
} from '@/lib/validation';
import { can, canModifyOwnedBy, canReadSensitive, normalizeRole } from '@/lib/rbac';
import { canChangeUserRole, canDecideBooking, isValidBookingTransition } from '@/lib/integrity';
import { needsMfaChallenge } from '@/lib/mfa';

describe('input validation', () => {
  it('rejects empty, oversized and control-character text', () => {
    expect(validateText('', { label: 'Post', maxLength: 10 }).ok).toBe(false);
    expect(validateText('x'.repeat(11), { label: 'Post', maxLength: 10 }).ok).toBe(false);
    expect(validateText('a\u0001b', { label: 'Post', maxLength: 10 }).ok).toBe(false);
    expect(validateText('  hello  ', { label: 'Post', maxLength: 10 })).toEqual({ ok: true, value: 'hello' });
  });

  it('validates email, phone, name, registration, totp, uuid, colour', () => {
    expect(validateEmail('  A@B.com ')).toEqual({ ok: true, value: 'a@b.com' });
    expect(validateEmail('not-an-email').ok).toBe(false);
    expect(validatePhone('+91 98765 43210')).toEqual({ ok: true, value: '9876543210' });
    expect(validatePhone('1234567890').ok).toBe(false);
    expect(validateName("Mary D'Souza").ok).toBe(true);
    expect(validateName('Bad123').ok).toBe(false);
    expect(validateRegistrationNumber('241302262').ok).toBe(true);
    expect(validateRegistrationNumber('bad number!').ok).toBe(false);
    expect(validateTotpCode('123456').ok).toBe(true);
    expect(validateTotpCode('12345').ok).toBe(false);
    expect(validateTotpCode('12a456').ok).toBe(false);
    expect(validateUuid('550e8400-e29b-41d4-a716-446655440000').ok).toBe(true);
    expect(validateUuid('nope').ok).toBe(false);
    expect(validateHexColor('#b8567a')).toEqual({ ok: true, value: '#B8567A' });
    expect(validateHexColor('red').ok).toBe(false);
  });

  it('validates date of birth, coordinates and time of day', () => {
    const now = new Date('2026-12-15T00:00:00Z');
    expect(validateDateOfBirth('2004-05-01', now).ok).toBe(true);
    expect(validateDateOfBirth('2015-05-01', now).ok).toBe(false); // under 16
    expect(validateDateOfBirth('2004-02-31', now).ok).toBe(false); // not a real date
    expect(validateCoordinates(28.6, 77.2).ok).toBe(true);
    expect(validateCoordinates(999, 77.2).ok).toBe(false);
    expect(validateCoordinates('x', 77.2).ok).toBe(false);
    expect(validateTimeOfDay(9, 30).ok).toBe(true);
    expect(validateTimeOfDay(24, 0).ok).toBe(false);
    expect(validateTimeOfDay(9, 60).ok).toBe(false);
  });

  it('caps chat and announcement fields', () => {
    expect(validateChatMessage('x'.repeat(4001)).ok).toBe(false);
    expect(validateChatMessage('hello').ok).toBe(true);
    expect(validateAnnouncement('Hi', 'Body').ok).toBe(true);
    expect(validateAnnouncement('', 'Body').ok).toBe(false);
    expect(validateAnnouncement('x'.repeat(121), 'Body').ok).toBe(false);
  });
});

describe('RBAC permission matrix', () => {
  it('gives each role only its own permissions', () => {
    expect(can('STUDENT', 'booking:create')).toBe(true);
    expect(can('STUDENT', 'booking:approve')).toBe(false);
    expect(can('STUDENT', 'announcement:publish')).toBe(false);
    expect(can('PEER', 'booking:approve')).toBe(true);
    expect(can('EXPERT', 'announcement:publish')).toBe(true);
    expect(can('EXPERT', 'users:manage-roles')).toBe(false);
    expect(can('ADMIN', 'users:manage-roles')).toBe(true);
    expect(can('ADMIN', 'sos:view-locations')).toBe(true);
    expect(can(null, 'chat:send')).toBe(false);
    expect(can('hacker', 'chat:send')).toBe(false);
    expect(normalizeRole('expert')).toBe('EXPERT');
  });
});

describe('Biba integrity levels', () => {
  it('no write up: lower roles cannot modify higher-owned data', () => {
    expect(canModifyOwnedBy('STUDENT', 'EXPERT', false)).toBe(false);
    expect(canModifyOwnedBy('STUDENT', 'ADMIN', false)).toBe(false);
    expect(canModifyOwnedBy('ADMIN', 'STUDENT', false)).toBe(true);
    expect(canModifyOwnedBy('STUDENT', 'STUDENT', true)).toBe(true); // own data
    expect(canModifyOwnedBy('EXPERT', 'EXPERT', false)).toBe(false); // peer's data, same level
  });

  it('no read down for sensitive operational data', () => {
    expect(canReadSensitive('STUDENT', 'ADMIN')).toBe(false);
    expect(canReadSensitive('EXPERT', 'ADMIN')).toBe(false);
    expect(canReadSensitive('ADMIN', 'ADMIN')).toBe(true);
  });
});

describe('Clark-Wilson integrity', () => {
  it('only well-formed booking transitions are allowed', () => {
    expect(isValidBookingTransition('pending', 'approved')).toBe(true);
    expect(isValidBookingTransition('approved', 'complete')).toBe(true);
    expect(isValidBookingTransition('complete', 'approved')).toBe(false);
    expect(isValidBookingTransition('rejected', 'approved')).toBe(false);
    expect(isValidBookingTransition('pending', 'complete')).toBe(false);
    expect(isValidBookingTransition(null, 'approved')).toBe(false);
  });

  it('separation of duties: requester cannot approve own booking', () => {
    const base = {
      actorRole: 'EXPERT', requesterId: 'student-1', providerId: 'expert-1',
      currentStatus: 'pending', nextStatus: 'approved',
    };
    expect(canDecideBooking({ ...base, actorId: 'expert-1' }).ok).toBe(true);
    expect(canDecideBooking({ ...base, actorId: 'student-1' }).ok).toBe(false);
    expect(canDecideBooking({ ...base, actorId: 'expert-2' }).ok).toBe(false);
    expect(canDecideBooking({ ...base, actorId: 'expert-1', actorRole: 'STUDENT' }).ok).toBe(false);
  });

  it('separation of duties: admin cannot change own role', () => {
    expect(canChangeUserRole({ actorId: 'a1', actorRole: 'ADMIN', targetId: 'u1', newRole: 'EXPERT' }).ok).toBe(true);
    expect(canChangeUserRole({ actorId: 'a1', actorRole: 'ADMIN', targetId: 'a1', newRole: 'STUDENT' }).ok).toBe(false);
    expect(canChangeUserRole({ actorId: 's1', actorRole: 'STUDENT', targetId: 's1', newRole: 'ADMIN' }).ok).toBe(false);
    expect(canChangeUserRole({ actorId: 'a1', actorRole: 'ADMIN', targetId: 'u1', newRole: 'SUPERUSER' }).ok).toBe(false);
  });
});

describe('MFA gate decision', () => {
  it('challenges only when a verified factor exists but session is aal1', () => {
    expect(needsMfaChallenge({ currentLevel: 'aal1', nextLevel: 'aal2' })).toBe(true);
    expect(needsMfaChallenge({ currentLevel: 'aal2', nextLevel: 'aal2' })).toBe(false);
    expect(needsMfaChallenge({ currentLevel: 'aal1', nextLevel: 'aal1' })).toBe(false);
    expect(needsMfaChallenge(null)).toBe(false);
  });
});
