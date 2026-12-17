// Clark-Wilson integrity rules, made practical for this app:
//
// 1. Well-formed transactions only — data changes through named
//    transitions (booking status machine below), never free-form edits.
//    A booking cannot jump from "complete" back to "approved", and a
//    rejected booking cannot be resurrected.
// 2. Separation of duties — the person who creates a request is never
//    the person who approves it; an admin cannot change their own role
//    or delete their own account through the admin tools. Experts and
//    admins may edit/delete any announcement, always audit-logged.
// 3. Every sensitive change is auditable — recordAudit() writes an
//    append-only row (DB triggers also log role and booking-status
//    changes server-side, see 20261215_rbac_mfa_integrity.sql).
//
// Biba rules (levels, no-write-up) live in lib/rbac.ts.

import { logger } from './logger';
import { supabase } from './supabase';
import { can, canReadSensitive, normalizeRole } from './rbac';

export type BookingStatus = 'pending' | 'approved' | 'rejected' | 'complete' | 'cancelled';

const BOOKING_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['complete', 'cancelled', 'rejected'],
  rejected: [],
  complete: [],
  cancelled: [],
};

export function normalizeBookingStatus(status: string | null | undefined): BookingStatus | null {
  const lower = (status ?? '').toLowerCase();
  return (Object.keys(BOOKING_TRANSITIONS) as BookingStatus[]).includes(lower as BookingStatus)
    ? (lower as BookingStatus)
    : null;
}

/** Clark-Wilson: only the listed transitions are well-formed. */
export function isValidBookingTransition(
  from: string | null | undefined,
  to: string | null | undefined,
): boolean {
  const f = normalizeBookingStatus(from);
  const t = normalizeBookingStatus(to);
  if (!f || !t) return false;
  return BOOKING_TRANSITIONS[f].includes(t);
}

/**
 * Separation of duties for booking decisions: the approver must hold
 * booking:approve, must be the person the session was booked with, and
 * must never be the student who requested it.
 */
export function canDecideBooking(input: {
  actorId: string | null | undefined;
  actorRole: string | null | undefined;
  requesterId: string | null | undefined;
  providerId: string | null | undefined;
  currentStatus: string | null | undefined;
  nextStatus: string | null | undefined;
}): { ok: true } | { ok: false; error: string } {
  if (!input.actorId) return { ok: false, error: 'Please sign in again.' };
  if (!can(input.actorRole, 'booking:approve')) {
    return { ok: false, error: 'Your role cannot decide bookings.' };
  }
  if (input.actorId === input.requesterId) {
    return { ok: false, error: 'You cannot approve your own booking request.' };
  }
  if (input.providerId && input.actorId !== input.providerId) {
    return { ok: false, error: 'Only the booked expert or peer can decide this booking.' };
  }
  if (!isValidBookingTransition(input.currentStatus, input.nextStatus)) {
    return { ok: false, error: 'This booking can no longer be changed.' };
  }
  return { ok: true };
}

/**
 * Separation of duties for admin role management: admins manage other
 * people's roles, never their own (prevents accidental self-lockout
 * and self-promotion loops), and only to a real role.
 */
export function canChangeUserRole(input: {
  actorId: string | null | undefined;
  actorRole: string | null | undefined;
  targetId: string | null | undefined;
  newRole: string | null | undefined;
}): { ok: true } | { ok: false; error: string } {
  if (!input.actorId || !input.targetId) return { ok: false, error: 'User not found.' };
  if (!can(input.actorRole, 'users:manage-roles')) {
    return { ok: false, error: 'Only an admin can change roles.' };
  }
  if (input.actorId === input.targetId) {
    return { ok: false, error: 'You cannot change your own role.' };
  }
  if (!normalizeRole(input.newRole)) return { ok: false, error: 'Choose a valid role.' };
  return { ok: true };
}

export type AuditAction =
  | 'role.change'
  | 'booking.decide'
  | 'announcement.create'
  | 'announcement.delete'
  | 'announcement.edit'
  | 'community.moderate'
  | 'account.delete'
  | 'auth.login'
  | 'report.create'
  | 'user.block'
  | 'user.unblock'
  | 'mfa.enroll'
  | 'mfa.unenroll';

/** Plain label for the admin activity-log page. */
export function activityLabel(action: string): string {
  const labels: Record<string, string> = {
    'role.change': 'Role changed',
    'booking.decide': 'Booking decided',
    'announcement.create': 'Announcement posted',
    'announcement.edit': 'Announcement edited',
    'announcement.delete': 'Announcement deleted',
    'community.moderate': 'Community moderated',
    'account.delete': 'Account deleted',
    'auth.login': 'Signed in',
    'report.create': 'Report submitted',
    'user.block': 'User blocked',
    'user.unblock': 'User unblocked',
    'mfa.enroll': 'Authenticator switched on',
    'mfa.unenroll': 'Authenticator switched off',
  };
  return labels[action] ?? action;
}

/**
 * Append-only audit trail. Best-effort from the client (a failed audit
 * write never blocks the user's action); the database triggers are the
 * authoritative record for role/booking changes. Never put message
 * bodies, journal text or secrets in `details`.
 */
export async function recordAudit(
  action: AuditAction,
  targetType: string,
  targetId: string | null,
  details: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    const actorId = data.user?.id;
    if (!actorId) return;
    // Stamp name/role so the admin log stays readable even after the
    // actor's account is gone. Pre-migration tables lack the columns,
    // so fall back to the plain row instead of losing the log.
    const { data: profile } = await supabase
      .from('profiles').select('name, type').eq('id', actorId).maybeSingle();
    const { error } = await supabase.from('audit_log').insert([{
      actor_id: actorId,
      actor_name: profile?.name ?? null,
      actor_role: profile?.type ?? null,
      action,
      target_type: targetType,
      target_id: targetId,
      details,
    }]);
    if (error) {
      const { error: retryError } = await supabase.from('audit_log').insert([{
        actor_id: actorId, action, target_type: targetType,
        target_id: targetId, details,
      }]);
      if (retryError) logger.warn('Audit log write failed');
    }
  } catch {
    logger.warn('Audit log write failed');
  }
}

/**
 * Clark-Wilson separation of duties for private data:
 * - A conversation is readable only by its two participants. Admin
 *   (full access for managing the app) still never reads other
 *   people's messages, and neither does an expert.
 * - The sensitive inbox (help messages, SOS locations, reports)
 *   belongs to admin only; experts see student booking details, not
 *   help/SOS. The database RLS repeats both rules.
 */
export function canReadConversation(input: {
  actorId: string | null | undefined;
  senderId: string | null | undefined;
  receiverId: string | null | undefined;
}): boolean {
  if (!input.actorId) return false;
  return input.actorId === input.senderId || input.actorId === input.receiverId;
}

export function canAccessSensitiveInbox(
  role: string | null | undefined,
): boolean {
  return can(role, 'help:read-all') && canReadSensitive(role, 'ADMIN');
}

/**
 * Announcement management: the author manages their own; expert/admin
 * may manage any announcement (always audit-logged by the caller).
 * Student/peer never manage announcements.
 */
export function canManageAnnouncement(input: {
  actorId: string | null | undefined;
  actorRole: string | null | undefined;
  authorId: string | null | undefined;
}): boolean {
  if (!input.actorId) return false;
  if (can(input.actorRole, 'announcement:manage-all')) return true;
  return input.actorId === input.authorId
    && can(input.actorRole, 'announcement:manage-own');
}

/**
 * Well-formed role change: nobody changes their own role from the
 * app. The role chosen at registration stays; only an admin can
 * change another user's role (database guard enforces the same).
 */
export function isWellFormedRoleChange(input: {
  actorId: string | null | undefined;
  actorRole: string | null | undefined;
  targetId: string | null | undefined;
  currentRole: string | null | undefined;
  newRole: string | null | undefined;
}): { ok: true } | { ok: false; error: string } {
  const next = normalizeRole(input.newRole);
  if (!input.actorId || !input.targetId || !next) {
    return { ok: false, error: 'Choose a valid role.' };
  }
  if (input.actorId === input.targetId) {
    return { ok: false, error: 'You cannot change your own role.' };
  }
  return canChangeUserRole({
    actorId: input.actorId,
    actorRole: input.actorRole,
    targetId: input.targetId,
    newRole: next,
  });
}
