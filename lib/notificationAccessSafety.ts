import type { Notification } from '@/types/Notification';
import { can } from './rbac';

type SenderProfile = { id?: unknown; name?: unknown; type?: unknown };
type Draft = Pick<Notification, 'sender_id' | 'sender_type' | 'receiver_type' | 'title' | 'message' | 'priority'>;

export function isAuthenticatedNotificationOwner(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
): boolean {
  return Boolean(requestedId && authenticatedId && requestedId === authenticatedId);
}

// Client-side defense in depth. Database RLS must independently enforce
// sender ownership, privileges, and permitted announcement audiences.
export function isAuthorizedNotificationAuthor(
  authenticatedId: string | null | undefined,
  profile: SenderProfile | null | undefined,
  claimedSenderType: Notification['sender_type'],
): boolean {
  return Boolean(authenticatedId && profile?.id === authenticatedId &&
    can(typeof profile?.type === 'string' ? profile.type : null, 'announcement:publish') &&
    profile?.type === claimedSenderType &&
    typeof profile?.name === 'string' && profile.name.trim().length > 0);
}

export function isValidNotificationDraft(draft: Draft): boolean {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  const message = typeof draft.message === 'string' ? draft.message.trim() : '';
  return Boolean(draft.sender_id &&
    (draft.sender_type === 'EXPERT' || draft.sender_type === 'ADMIN') &&
    ['ALL', 'STUDENTS', 'EXPERTS', 'PEERS'].includes(draft.receiver_type) &&
    ['LOW', 'MEDIUM', 'HIGH'].includes(draft.priority) &&
    title.length > 0 && title.length <= 120 &&
    message.length > 0 && message.length <= 1000);
}

export function isConfirmedNotificationInsert(
  saved: Partial<Notification> | null | undefined,
  expected: Draft,
): boolean {
  return Boolean(saved && typeof saved.id === 'string' && saved.id.length > 0 &&
    saved.sender_id === expected.sender_id &&
    saved.sender_type === expected.sender_type &&
    saved.receiver_type === expected.receiver_type &&
    saved.title === expected.title &&
    saved.message === expected.message &&
    saved.priority === expected.priority);
}

export function isConfirmedNotificationDelete(
  saved: { id?: unknown } | null | undefined,
  notificationId: string,
): boolean {
  return Boolean(notificationId && saved?.id === notificationId);
}

export function isConfirmedNotificationUpdate(
  saved: Partial<Notification> | null | undefined,
  expected: Draft & { id: string },
): boolean {
  return Boolean(saved?.id === expected.id &&
    isConfirmedNotificationInsert(saved, expected));
}
