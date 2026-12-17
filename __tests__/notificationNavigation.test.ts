import {
  claimNotificationResponse,
  parseMessageNotificationTarget,
  setActiveChatSenderId,
  setBlockedSenderIds,
  shouldSuppressMessageNotification,
} from '@/lib/notificationNavigation';

const SENDER = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

afterEach(() => {
  setActiveChatSenderId(null);
  setBlockedSenderIds(new Set());
});

describe('parseMessageNotificationTarget', () => {
  it('accepts message pushes and legacy local types', () => {
    expect(parseMessageNotificationTarget({ type: 'message', senderId: SENDER }))
      .toEqual({ senderId: SENDER });
    expect(parseMessageNotificationTarget({ type: 'chat', senderId: SENDER }))
      .toEqual({ senderId: SENDER });
    expect(parseMessageNotificationTarget({ type: 'expert_chat', senderId: SENDER }))
      .toEqual({ senderId: SENDER });
  });

  it('rejects other types and malformed sender ids', () => {
    expect(parseMessageNotificationTarget({ type: 'mood_reminder', senderId: SENDER })).toBeNull();
    expect(parseMessageNotificationTarget({ type: 'message', senderId: 'not-a-uuid' })).toBeNull();
    expect(parseMessageNotificationTarget({ type: 'message' })).toBeNull();
    expect(parseMessageNotificationTarget(null)).toBeNull();
    expect(parseMessageNotificationTarget('message')).toBeNull();
  });
});

describe('claimNotificationResponse', () => {
  it('claims each response once (listener + cold-start dedupe)', () => {
    expect(claimNotificationResponse('notif-1')).toBe(true);
    expect(claimNotificationResponse('notif-1')).toBe(false);
    expect(claimNotificationResponse('notif-2')).toBe(true);
    expect(claimNotificationResponse(undefined)).toBe(false);
    expect(claimNotificationResponse('')).toBe(false);
  });
});

describe('shouldSuppressMessageNotification', () => {
  it('suppresses the active chat sender and blocked senders only', () => {
    setActiveChatSenderId(SENDER);
    setBlockedSenderIds(new Set([OTHER]));
    expect(shouldSuppressMessageNotification({ type: 'message', senderId: SENDER })).toBe(true);
    expect(shouldSuppressMessageNotification({ type: 'message', senderId: OTHER })).toBe(true);
    setActiveChatSenderId(null);
    setBlockedSenderIds(new Set());
    expect(shouldSuppressMessageNotification({ type: 'message', senderId: SENDER })).toBe(false);
    expect(shouldSuppressMessageNotification({ type: 'mood_reminder' })).toBe(false);
  });
});
