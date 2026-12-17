// Push request check: one authenticated recipient only. Status describes
// Expo's response, not device delivery.
export type PushRequestStatus = 'accepted' | 'no_registered_tokens' | 'rejected';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isSupportedMessagePushRequest(
  userIds: unknown,
  data: unknown,
): boolean {
  if (!Array.isArray(userIds) || userIds.length !== 1 ||
      typeof userIds[0] !== 'string' || !UUID.test(userIds[0])) return false;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const payload = data as { type?: unknown; senderId?: unknown; messageId?: unknown };
  return payload.type === 'message' &&
    typeof payload.senderId === 'string' && UUID.test(payload.senderId) &&
    typeof payload.messageId === 'string' && UUID.test(payload.messageId) &&
    payload.senderId !== userIds[0];
}

export function classifyMessagePushResponse(response: unknown): PushRequestStatus {
  if (typeof response !== 'object' || response === null || Array.isArray(response)) {
    return 'rejected';
  }
  const value = response as {
    success?: unknown;
    status?: unknown;
    ticketCount?: unknown;
    message?: unknown;
  };
  if (value.success !== true) return 'rejected';
  if (value.status === 'accepted' &&
      typeof value.ticketCount === 'number' &&
      Number.isSafeInteger(value.ticketCount) && value.ticketCount > 0) {
    return 'accepted';
  }
  if (value.message === 'NO_REGISTERED_TOKENS' &&
      value.status === undefined && value.ticketCount === undefined) {
    return 'no_registered_tokens';
  }
  return 'rejected';
}

export type EventPushType = 'announcement' | 'booking';

/** Announcement/booking push: only the row id travels; server verifies. */
export function isSupportedEventPushRequest(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const payload = data as { type?: unknown; id?: unknown };
  return (payload.type === 'announcement' || payload.type === 'booking') &&
    typeof payload.id === 'string' && UUID.test(payload.id);
}
