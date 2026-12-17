// Account settings validation + export helpers.
export const notificationsPrefKey = (userId: string) => `settings.v1.${userId}.notifications`;
export const reminderHourKey = (userId: string) => `settings.v1.${userId}.reminder_hour`;
export const reminderNotificationIdKey = (userId: string) => `settings.v1.${userId}.reminder_id`;
export const REMINDER_HOURS = [8, 13, 18, 20] as const;

export function normalizePhone(value: string): string {
  return value.replace(/[\s()-]/g, '').replace(/^\+91/, '');
}
export function isValidPhone(value: string): boolean {
  return /^[6-9]\d{9}$/.test(normalizePhone(value));
}
export function isValidCourse(value: string): boolean {
  const v = value.trim();
  return v.length >= 2 && v.length <= 80;
}
export function isValidReminderHour(hour: number): boolean {
  return (REMINDER_HOURS as readonly number[]).includes(hour);
}
/** Deletion needs the typed word AND the account password. */
export function deletionGateReady(typed: string, password: string): boolean {
  return typed.trim() === 'DELETE' && password.length > 0;
}
export function buildDataExport(parts: {
  profile: unknown; journal: unknown; gratitude: unknown; moods: unknown;
}): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...parts }, null, 2);
}

/** Age in whole years from a DD/MM/YYYY date of birth, or null if invalid. */
export function ageFromDob(dob: string, today = new Date()): number | null {
  const parts = dob.split('/').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  const [day, month, year] = parts;
  const birth = new Date(year, month - 1, day);
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null;
  let age = today.getFullYear() - year;
  const beforeBirthday = today.getMonth() < month - 1 ||
    (today.getMonth() === month - 1 && today.getDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}
export const MINIMUM_REGISTRATION_AGE = 16;

/** DD/MM/YYYY (form) -> YYYY-MM-DD (database). Null when invalid. */
export function dobToIso(dob: string): string | null {
  const parts = dob.split('/').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  const [day, month, year] = parts;
  const birth = new Date(year, month - 1, day);
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}
