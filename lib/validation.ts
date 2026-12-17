// Central input validation for every form/write path in the app.
// Rule: nothing reaches Supabase, storage or a notification unless it
// passes one of these checks first (length, format, range, enum).
// The database repeats the important limits as CHECK constraints
// (see supabase/migrations/20261215_rbac_mfa_integrity.sql), so a
// modified client still cannot store oversized or malformed rows.

import { INPUT_LIMITS } from './inputSafety';

export type ValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

const ok = (value: string): ValidationResult => ({ ok: true, value });
const fail = (error: string): ValidationResult => ({ ok: false, error });

/** Required free text with a hard length cap. Returns the trimmed value. */
export function validateText(
  input: unknown,
  opts: { label: string; maxLength: number; minLength?: number; required?: boolean },
): ValidationResult {
  if (typeof input !== 'string') {
    return opts.required === false ? ok('') : fail(`${opts.label} is required.`);
  }
  const value = input.trim();
  if (!value) {
    return opts.required === false ? ok('') : fail(`${opts.label} is required.`);
  }
  if (value.length < (opts.minLength ?? 1)) {
    return fail(`${opts.label} must be at least ${opts.minLength} characters.`);
  }
  if (value.length > opts.maxLength) {
    return fail(`${opts.label} must be at most ${opts.maxLength} characters.`);
  }
  // Control characters (except newline/tab in long text) never belong in
  // stored user text; they break logs, notifications and exports.
  // Bidi overrides/zero-width marks can spoof names in chat and logs.
  // ZWNJ/ZWJ (U+200C/U+200D) stay allowed: Hindi conjuncts and
  // emoji sequences legitimately need them.
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(value)) {
    return fail(`${opts.label} contains invalid characters.`);
  }
  return ok(value);
}

const EMAIL_RE =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;

export function validateEmail(input: unknown): ValidationResult {
  const base = validateText(input, { label: 'Email', maxLength: INPUT_LIMITS.email });
  if (!base.ok) return base;
  const value = base.value.toLowerCase();
  if (!EMAIL_RE.test(value)) return fail('Enter a valid email address.');
  return ok(value);
}

/** Indian mobile: optional +91/91 prefix, then 10 digits starting 6-9. */
export function validatePhone(input: unknown): ValidationResult {
  if (typeof input !== 'string') return fail('Phone number is required.');
  const digits = input.replace(/[\s()-]/g, '').replace(/^\+91/, '').replace(/^91(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return fail('Enter a valid 10-digit mobile number.');
  }
  return ok(digits);
}

export function validateName(input: unknown): ValidationResult {
  const base = validateText(input, { label: 'Name', maxLength: INPUT_LIMITS.name, minLength: 2 });
  if (!base.ok) return base;
  if (!/^[\p{L}][\p{L}\s.'-]*$/u.test(base.value)) {
    return fail('Name can only contain letters, spaces, dots, hyphens and apostrophes.');
  }
  return base;
}

export function validateRegistrationNumber(input: unknown): ValidationResult {
  const base = validateText(input, {
    label: 'Registration number',
    maxLength: INPUT_LIMITS.registrationNumber,
  });
  if (!base.ok) return base;
  if (!/^[A-Za-z0-9/-]+$/.test(base.value) || !/[A-Za-z0-9]/.test(base.value)) {
    return fail('Registration number contains invalid characters.');
  }
  return ok(base.value.toUpperCase());
}

/** Authenticator (TOTP) codes are always exactly 6 digits. */
export function validateTotpCode(input: unknown): ValidationResult {
  if (typeof input !== 'string') return fail('Enter the 6-digit code.');
  const value = input.replace(/\s/g, '');
  if (!/^\d{6}$/.test(value)) return fail('Enter the 6-digit code from your authenticator app.');
  return ok(value);
}

/** Date of birth: real calendar date, not in the future, age 16-100. */
export function validateDateOfBirth(input: unknown, now = new Date()): ValidationResult {
  if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return fail('Enter your date of birth.');
  }
  const value = input.trim();
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d
  ) {
    return fail('Enter a valid date of birth.');
  }
  const ageMs = now.getTime() - date.getTime();
  const age = ageMs / (365.25 * 24 * 60 * 60 * 1000);
  if (age < 16) return fail('You must be at least 16 years old to register.');
  if (age > 100) return fail('Enter a valid date of birth.');
  return ok(value);
}

export function validateEnum<T extends string>(
  input: unknown,
  allowed: readonly T[],
  label: string,
): { ok: true; value: T } | { ok: false; error: string } {
  if (typeof input === 'string' && (allowed as readonly string[]).includes(input)) {
    return { ok: true, value: input as T };
  }
  return { ok: false, error: `${label} is invalid.` };
}

export function validateUuid(input: unknown, label = 'Id'): ValidationResult {
  if (typeof input !== 'string') return fail(`${label} is invalid.`);
  const value = input.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return fail(`${label} is invalid.`);
  }
  return ok(value.toLowerCase());
}

/** Strict numeric parse: null/''/boolean must not silently become 0. */
function strictNumber(input: unknown): number {
  if (typeof input === 'number') return input;
  if (typeof input === 'string' && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(input.trim())) {
    return Number(input.trim());
  }
  return NaN;
}

/** GPS coordinates for SOS sharing: finite and inside real ranges. */
export function validateCoordinates(
  latitude: unknown,
  longitude: unknown,
): { ok: true; latitude: number; longitude: number } | { ok: false; error: string } {
  const lat = strictNumber(latitude);
  const lng = strictNumber(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: 'Location is invalid.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'Location is invalid.' };
  }
  return { ok: true, latitude: lat, longitude: lng };
}

/** Hour/minute pair for custom schedule slots (24h clock). */
export function validateTimeOfDay(
  hour: unknown,
  minute: unknown,
): { ok: true; hour: number; minute: number } | { ok: false; error: string } {
  const h = strictNumber(hour);
  const m = strictNumber(minute);
  if (!Number.isInteger(h) || h < 0 || h > 23) return { ok: false, error: 'Enter a valid hour (0-23).' };
  if (!Number.isInteger(m) || m < 0 || m > 59) return { ok: false, error: 'Enter valid minutes (0-59).' };
  return { ok: true, hour: h, minute: m };
}

/** Hex colour from the colour picker, e.g. #7452C2. */
export function validateHexColor(input: unknown): ValidationResult {
  if (typeof input !== 'string') return fail('Enter a valid colour.');
  const value = input.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(value)) return fail('Enter a colour like #7452C2.');
  return ok(value.toUpperCase());
}

// ---- Domain limits shared by client checks and DB CHECK constraints ----
export const FIELD_LIMITS = {
  chatMessage: 4000,
  communityPost: 5000,
  communityComment: 2000,
  announcementTitle: 120,
  announcementMessage: 2000,
  helpMessage: INPUT_LIMITS.helpMessage,
  moodNote: 280,
  journalEntry: INPUT_LIMITS.journalEntry,
  gratitudeItem: INPUT_LIMITS.gratitudeItem,
  search: INPUT_LIMITS.search,
} as const;

export const validateChatMessage = (input: unknown) =>
  validateText(input, { label: 'Message', maxLength: FIELD_LIMITS.chatMessage });
export const validateCommunityPost = (input: unknown) =>
  validateText(input, { label: 'Post', maxLength: FIELD_LIMITS.communityPost, required: false });
export const validateCommunityComment = (input: unknown) =>
  validateText(input, { label: 'Comment', maxLength: FIELD_LIMITS.communityComment });
export const validateAnnouncement = (title: unknown, message: unknown) => {
  const t = validateText(title, { label: 'Title', maxLength: FIELD_LIMITS.announcementTitle });
  if (!t.ok) return t;
  const m = validateText(message, { label: 'Message', maxLength: FIELD_LIMITS.announcementMessage });
  if (!m.ok) return m;
  return { ok: true as const, title: t.value, message: m.value };
};
