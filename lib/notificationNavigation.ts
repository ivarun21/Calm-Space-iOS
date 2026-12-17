/**
 * Notification tap routing + foreground suppression.
 * Pure helpers so the rules are unit-testable without the native module.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Push payloads use 'message'; older local notifications used these. */
const MESSAGE_NOTIFICATION_TYPES = new Set([
  'message',
  'chat',
  'expert_chat',
  'consultation',
]);

export interface MessageNotificationTarget {
  senderId: string;
}

/** Extract the chat partner from a notification payload, or null. */
export function parseMessageNotificationTarget(
  data: unknown,
): MessageNotificationTarget | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const payload = data as { type?: unknown; senderId?: unknown };
  if (typeof payload.type !== 'string' ||
      !MESSAGE_NOTIFICATION_TYPES.has(payload.type)) return null;
  if (typeof payload.senderId !== 'string' || !UUID_RE.test(payload.senderId)) {
    return null;
  }
  return { senderId: payload.senderId };
}

const handledResponseIds = new Set<string>();

/**
 * Claim a notification response exactly once per app session. The tap
 * listener and the cold-start last-response check can both deliver the
 * same response; only the first claim may navigate.
 */
export function claimNotificationResponse(identifier: unknown): boolean {
  if (typeof identifier !== 'string' || !identifier) return false;
  if (handledResponseIds.has(identifier)) return false;
  // Bound memory on long-lived sessions; identifiers are unique per
  // notification, so dropping the oldest claims is safe.
  if (handledResponseIds.size >= 100) handledResponseIds.clear();
  handledResponseIds.add(identifier);
  return true;
}

// Foreground suppression: while a chat with the sender is open, or the
// sender is blocked, a message notification must not banner over the app.
let activeChatSenderId: string | null = null;
let blockedSenderIds: ReadonlySet<string> = new Set();

export function setActiveChatSenderId(senderId: string | null): void {
  activeChatSenderId = senderId;
}

export function setBlockedSenderIds(ids: ReadonlySet<string>): void {
  blockedSenderIds = ids;
}

export function shouldSuppressMessageNotification(data: unknown): boolean {
  const target = parseMessageNotificationTarget(data);
  if (!target) return false;
  return target.senderId === activeChatSenderId ||
    blockedSenderIds.has(target.senderId);
}
