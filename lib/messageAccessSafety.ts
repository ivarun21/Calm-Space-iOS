import type { ChatMessage } from '@/types/Message';

/** Client-side data isolation. Supabase RLS is still the authorization boundary. */
export function isAuthenticatedMessageAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
): boolean {
  return Boolean(requestedId && authenticatedId && requestedId === authenticatedId);
}

export function isAuthenticatedChatParticipant(
  authenticatedId: string | null | undefined,
  firstId: string | null | undefined,
  secondId: string | null | undefined,
): boolean {
  return Boolean(authenticatedId && firstId && secondId && firstId !== secondId &&
    (authenticatedId === firstId || authenticatedId === secondId));
}

export function isMessageForAccount(
  message: Partial<ChatMessage> | null | undefined,
  accountId: string,
): boolean {
  return Boolean(message && accountId &&
    (message.sender_id === accountId || message.receiver_id === accountId));
}

export function isConfirmedMessageInsert(
  saved: Partial<ChatMessage> | null | undefined,
  requested: Pick<ChatMessage, 'sender_id' | 'receiver_id' | 'message'>,
): boolean {
  return Boolean(saved && saved.id != null && String(saved.id) &&
    saved.sender_id === requested.sender_id &&
    saved.receiver_id === requested.receiver_id &&
    saved.message === requested.message);
}

/**
 * Insert outcome. A successful insert whose row is not returned
 * (returning filtered by the select policy) is still a sent message:
 * PostgREST reports an error when the insert itself is rejected, so
 * "no error, no row" must never show a false failure warning.
 */
export type MessageInsertOutcome = 'confirmed' | 'sent-unreturned' | 'failed';

export function classifyMessageInsert(
  error: unknown,
  saved: Partial<ChatMessage> | null | undefined,
  requested: Pick<ChatMessage, 'sender_id' | 'receiver_id' | 'message'>,
): MessageInsertOutcome {
  if (error) return 'failed';
  if (isConfirmedMessageInsert(saved, requested)) return 'confirmed';
  return saved ? 'failed' : 'sent-unreturned';
}
