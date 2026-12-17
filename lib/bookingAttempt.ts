/** Pure helpers for one booking attempt (student -> expert/peer). */

export interface SlotOwnerLike {
  expert_id?: unknown;
  peer_id?: unknown;
  expert_registration_number?: unknown;
  peer_registration_number?: unknown;
}

/**
 * The slot row is the truth about who owns the time. Slots are loaded
 * by owner id OR registration number, so a legacy row can belong to an
 * older profile id than the person card the student tapped; booking
 * must claim the slot under its own owner, not the card's id.
 */
export function resolveSlotOwner(
  slot: SlotOwnerLike,
  type: 'EXPERT' | 'PEER',
  fallbackId: string,
  fallbackRegistration: string,
): { expertId: string; expertRegistrationNumber: string } {
  const ownerId = type === 'EXPERT' ? slot.expert_id : slot.peer_id;
  const ownerReg = type === 'EXPERT'
    ? slot.expert_registration_number
    : slot.peer_registration_number;
  return {
    expertId: ownerId != null && String(ownerId).trim()
      ? String(ownerId)
      : fallbackId,
    expertRegistrationNumber: ownerReg != null && String(ownerReg).trim()
      ? String(ownerReg)
      : fallbackRegistration,
  };
}

/**
 * True only when the booking RPC itself is missing/unreachable, so the
 * edge function is worth trying. A real RPC answer (slot taken, bad
 * slot, incomplete profile) is final: the edge function runs the same
 * server logic and would only repeat the refusal.
 */
export function isBookingRpcMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; status?: unknown; message?: unknown };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  return code === 'PGRST202' ||
    candidate.status === 404 ||
    /could not find the function|function .* does not exist|schema cache/i.test(message) ||
    /failed to send|fetch/i.test(message);
}
