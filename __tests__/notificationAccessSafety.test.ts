import {
  isAuthenticatedNotificationOwner,
  isAuthorizedNotificationAuthor,
  isValidNotificationDraft,
  isConfirmedNotificationInsert,
  isConfirmedNotificationDelete,
} from '@/lib/notificationAccessSafety';

const draft = {
  sender_id: 'expert-a',
  sender_type: 'EXPERT' as const,
  receiver_type: 'STUDENTS' as const,
  title: 'Office hours',
  message: 'Appointments are available today.',
  priority: 'MEDIUM' as const,
};

describe('notification ownership and confirmation', () => {
  it('rejects reads and mutations for a different account', () => {
    expect(isAuthenticatedNotificationOwner('a', 'a')).toBe(true);
    expect(isAuthenticatedNotificationOwner('a', 'b')).toBe(false);
    expect(isAuthenticatedNotificationOwner('a', undefined)).toBe(false);
  });

  it('requires a matching EXPERT or ADMIN profile before creating announcements', () => {
    expect(isAuthorizedNotificationAuthor('a', { id: 'a', name: 'Expert', type: 'EXPERT' }, 'EXPERT')).toBe(true);
    expect(isAuthorizedNotificationAuthor('a', { id: 'a', name: 'Admin', type: 'ADMIN' }, 'ADMIN')).toBe(true);
    expect(isAuthorizedNotificationAuthor('a', { id: 'b', name: 'Expert', type: 'EXPERT' }, 'EXPERT')).toBe(false);
    expect(isAuthorizedNotificationAuthor('a', { id: 'a', name: 'Student', type: 'STUDENT' }, 'STUDENT')).toBe(false);
    expect(isAuthorizedNotificationAuthor('a', { id: 'a', name: 'Expert', type: 'EXPERT' }, 'ADMIN')).toBe(false);
  });

  it('rejects blank, oversized, or invalid audience announcements', () => {
    expect(isValidNotificationDraft(draft)).toBe(true);
    expect(isValidNotificationDraft({ ...draft, title: ' ' })).toBe(false);
    expect(isValidNotificationDraft({ ...draft, message: 'x'.repeat(1001) })).toBe(false);
    expect(isValidNotificationDraft({ ...draft, receiver_type: 'INVALID' as any })).toBe(false);
  });

  it('requires the saved notification to match the requested announcement', () => {
    expect(isConfirmedNotificationInsert({ id: 'n1', ...draft }, draft)).toBe(true);
    expect(isConfirmedNotificationInsert(null, draft)).toBe(false);
    expect(isConfirmedNotificationInsert({ id: 'n1', ...draft, sender_id: 'other' }, draft)).toBe(false);
    expect(isConfirmedNotificationInsert({ id: 'n1', ...draft, message: 'different' }, draft)).toBe(false);
  });

  it('requires the exact notification to be returned by a deletion', () => {
    expect(isConfirmedNotificationDelete({ id: 'n1' }, 'n1')).toBe(true);
    expect(isConfirmedNotificationDelete(null, 'n1')).toBe(false);
    expect(isConfirmedNotificationDelete({ id: 'n2' }, 'n1')).toBe(false);
  });
});
