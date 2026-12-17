// Expo "ok" tickets mean Expo accepted the push, not device delivery.
export function acceptedPushTickets(payload: unknown, expectedCount: number): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      !Number.isInteger(expectedCount) || expectedCount < 1) return false;
  const result = payload as { data?: unknown; errors?: unknown };
  if (result.errors !== undefined && (!Array.isArray(result.errors) || result.errors.length > 0)) {
    return false;
  }

  const tickets = Array.isArray(result.data) ? result.data : [result.data];
  return tickets.length === expectedCount && tickets.every(ticket =>
    ticket !== null && typeof ticket === 'object' && !Array.isArray(ticket) &&
    (ticket as { status?: unknown }).status === 'ok' &&
    typeof (ticket as { id?: unknown }).id === 'string' &&
    ((ticket as { id: string }).id).length > 0
  );
}
