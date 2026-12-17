// Login attempt guard: repeated wrong-password tries against an
// account (or from one network address) pause sign-in for 1 minute.
// The counting lives in the database (login_attempts +
// record_login_attempt / login_block_status, see
// 20261216_login_attempt_guard.sql) because only the server sees the
// real client IP; the app just asks before/after each attempt.
// Fail-open by design: if the guard is not live yet or unreachable,
// sign-in proceeds exactly as before — a guard outage must never lock
// every student out of the app.

import { supabase } from './supabase';

export const LOGIN_BLOCK_SECONDS = 60;
export const LOGIN_MAX_FAILURES = 5;

export type LoginBlockState =
  | { blocked: false }
  | { blocked: true; secondsLeft: number };

/** Pure: seconds left from a blocked-until timestamp (ISO or epoch ms). */
export function blockSecondsLeft(
  blockedUntil: string | number | null | undefined,
  nowMs: number,
): number {
  if (blockedUntil == null) return 0;
  const untilMs = typeof blockedUntil === 'number'
    ? blockedUntil
    : Date.parse(blockedUntil);
  if (!Number.isFinite(untilMs)) return 0;
  return Math.max(0, Math.ceil((untilMs - nowMs) / 1000));
}

export function loginBlockMessage(secondsLeft: number): string {
  const seconds = Math.max(1, Math.ceil(secondsLeft));
  return `Too many wrong attempts. Please wait ${seconds} second${seconds === 1 ? '' : 's'} and try again.`;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Ask the server whether this account/IP is inside the 1-minute pause. */
export async function checkLoginBlock(email: string): Promise<LoginBlockState> {
  try {
    const { data, error } = await supabase.rpc('login_block_status', {
      p_email: normalizeEmail(email),
    });
    if (error || !data) return { blocked: false };
    const secondsLeft = blockSecondsLeft(
      (data as { blocked_until?: string | null }).blocked_until,
      Date.now(),
    );
    return secondsLeft > 0 ? { blocked: true, secondsLeft } : { blocked: false };
  } catch {
    return { blocked: false };
  }
}

/**
 * Record one attempt outcome. Returns the block state after recording,
 * so the caller can immediately show the 1-minute pause message when
 * this failure was the one that tripped it.
 */
export async function recordLoginAttempt(
  email: string,
  success: boolean,
): Promise<LoginBlockState> {
  try {
    const { data, error } = await supabase.rpc('record_login_attempt', {
      p_email: normalizeEmail(email),
      p_success: success,
    });
    if (error || !data) return { blocked: false };
    const secondsLeft = blockSecondsLeft(
      (data as { blocked_until?: string | null }).blocked_until,
      Date.now(),
    );
    return secondsLeft > 0 ? { blocked: true, secondsLeft } : { blocked: false };
  } catch {
    return { blocked: false };
  }
}
