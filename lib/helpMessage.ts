// Help request helpers: payload shape and user-facing errors.
// Raw database errors (RLS policy names, table names) must never
// reach the user; they only go to the logger.

import { validateEmail, validateName, validateRegistrationNumber } from './validation';

export interface HelpSender {
  id?: string | null;
  name?: string | null;
  type?: string | null;
  email?: string | null;
  registrationNumber?: string | number | null;
}

export type HelpContactCheck =
  | { ok: true; name: string; email: string; registrationNumber: string | null }
  | { ok: false; error: string };

/**
 * Help form contact rules (Varun, 16 Dec 2026): name and email are
 * mandatory so admin knows who asked, registration number optional.
 */
export function validateHelpContact(input: {
  name: string;
  email: string;
  registrationNumber: string;
}): HelpContactCheck {
  if (!input.name.trim()) return { ok: false, error: 'Please enter your name.' };
  const name = validateName(input.name);
  if (!name.ok) return { ok: false, error: 'Please enter your correct name.' };
  if (!input.email.trim()) return { ok: false, error: 'Please enter your email address.' };
  const email = validateEmail(input.email);
  if (!email.ok) return { ok: false, error: 'Please enter a valid email address (e.g., name@example.com).' };
  let registrationNumber: string | null = null;
  if (input.registrationNumber.trim()) {
    const reg = validateRegistrationNumber(input.registrationNumber);
    if (!reg.ok || !/^\d{1,15}$/.test(reg.value) || /^0+$/.test(reg.value)) {
      return { ok: false, error: 'Registration number must contain only numbers.' };
    }
    registrationNumber = reg.value;
  }
  return { ok: true, name: name.value, email: email.value, registrationNumber };
}

export function buildHelpMessageRow(
  message: string,
  now = new Date(),
  sender?: HelpSender | null,
) {
  const timestamp = now.toISOString();
  const reg = sender?.registrationNumber;
  return {
    message: message.trim(),
    created_at: timestamp,
    updated_at: timestamp,
    // Who asked, so admins can tell and reply. Id/type only when
    // signed in; name/email/registration come from the help form
    // (or the signed-in profile) so pre-login help is not anonymous.
    sender_id: sender?.id ?? null,
    sender_name: sender?.name?.trim() || null,
    sender_type: sender?.type?.trim().toUpperCase() || null,
    sender_email: sender?.email?.trim().toLowerCase() || null,
    sender_registration_number:
      reg === null || reg === undefined || String(reg).trim() === ''
        ? null
        : Number(reg),
  };
}

/**
 * Fallback row for when the contact columns are not live yet: the
 * name/email/registration ride at the top of the message itself so
 * admin still sees who asked and help never stops working.
 */
export function buildHelpFallbackRow(
  message: string,
  now = new Date(),
  sender?: HelpSender | null,
) {
  const row = buildHelpMessageRow(message, now, sender);
  const lines = [
    row.sender_name ? `Name: ${row.sender_name}` : null,
    row.sender_email ? `Email: ${row.sender_email}` : null,
    row.sender_registration_number
      ? `Registration Number: ${row.sender_registration_number}` : null,
  ].filter(Boolean);
  return {
    message: lines.length ? `${lines.join('\n')}\n\n${row.message}` : row.message,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** True when the sender columns are not live yet: retry without them. */
export function isMissingSenderColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST204' || error?.code === '42703';
}

export function helpSendErrorMessage(error: { code?: string } | null | undefined): string {
  // 42501 = RLS / permission denied: the server is not accepting
  // help requests yet, retrying immediately will not help.
  if (error?.code === '42501') {
    return 'Help requests are not being accepted right now. Please try again later.';
  }
  return 'Failed to send your message. Please check your connection and try again.';
}
