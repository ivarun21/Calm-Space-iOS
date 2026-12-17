/**
 * Session cancel/delete rules (pure, unit-tested).
 * Varun's ask: the Delete button must remove the session properly —
 * from the database and from the recent/history list — not leave a
 * "cancelled" row sitting in the student's history.
 */

export interface DeletableBooking {
  id: string;
  student_id?: string | null;
  expert_id?: string | null;
  status?: string | null;
  session_type?: string | null;
}

export interface BookingRemovalPlan {
  /** Only the student who booked it may remove it from their history. */
  allowed: boolean;
  /** Pending/approved sessions hold a slot that must be freed. */
  freeSlot: boolean;
  isPeer: boolean;
}

export function planBookingRemoval(
  booking: DeletableBooking | null | undefined,
  profileId: string | null | undefined,
): BookingRemovalPlan {
  const allowed = Boolean(
    booking?.id && profileId && booking.student_id &&
    String(booking.student_id) === String(profileId),
  );
  const status = String(booking?.status ?? '').toLowerCase();
  return {
    allowed,
    freeSlot: allowed && (status === 'pending' || status === 'approved'),
    isPeer: String(booking?.session_type ?? '') === 'peer_listener',
  };
}

/**
 * Rows the student's own history/recent list may show. Cancelled rows
 * (including ones cancelled before this fix, or by the fallback path
 * when the database still blocks a hard delete) never reappear.
 */
export function visibleSessionHistory<T extends { status?: string | null }>(
  rows: readonly T[] | null | undefined,
): T[] {
  return (rows ?? []).filter(
    (row) => String(row?.status ?? '').toLowerCase() !== 'cancelled',
  );
}

/** True when an RPC error simply means the delete function is not live yet. */
export function isMissingDeleteRpc(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const message = String(
    (error as { message?: unknown } | null)?.message ?? '',
  ).toLowerCase();
  return code === 'PGRST202' || code === '42883' ||
    message.includes('delete_my_booking') &&
      (message.includes('not find') || message.includes('does not exist') ||
       message.includes('schema cache'));
}
