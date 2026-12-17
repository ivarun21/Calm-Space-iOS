jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null) },
}));
jest.mock('@/lib/supabase', () => ({ supabase: { channel: jest.fn(), removeChannel: jest.fn(), from: jest.fn() } }));
jest.mock('@/lib/notificationService', () => ({
  showIncomingMessageNotification: jest.fn(),
  syncAppBadgeCount: jest.fn(),
}));

import {
  formatUnreadBadge,
  shouldNotifyIncomingMessage,
} from '@/lib/unreadMessages';
import { setActiveChatSenderId, setBlockedSenderIds } from '@/lib/notificationNavigation';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('formatUnreadBadge', () => {
  it('hides at zero and below', () => {
    expect(formatUnreadBadge(0)).toBeNull();
    expect(formatUnreadBadge(-3)).toBeNull();
    expect(formatUnreadBadge(Number.NaN)).toBeNull();
  });

  it('shows the count and caps at 99+', () => {
    expect(formatUnreadBadge(1)).toBe('1');
    expect(formatUnreadBadge(7)).toBe('7');
    expect(formatUnreadBadge(99)).toBe('99');
    expect(formatUnreadBadge(100)).toBe('99+');
    expect(formatUnreadBadge(1234)).toBe('99+');
  });
});

describe('shouldNotifyIncomingMessage', () => {
  const row = {
    id: 'msg-1', sender_id: OTHER, receiver_id: ME,
    sender_name: 'Varun', is_read: false,
  };

  afterEach(() => {
    setActiveChatSenderId(null);
    setBlockedSenderIds(new Set());
  });

  it('notifies for a new unread message to me', () => {
    expect(shouldNotifyIncomingMessage(row, ME, new Set())).toBe(true);
  });

  it('never notifies twice for the same message', () => {
    expect(shouldNotifyIncomingMessage(row, ME, new Set(['msg-1']))).toBe(false);
  });

  it('ignores my own, already-read and other people\'s messages', () => {
    expect(shouldNotifyIncomingMessage({ ...row, sender_id: ME }, ME, new Set())).toBe(false);
    expect(shouldNotifyIncomingMessage({ ...row, is_read: true }, ME, new Set())).toBe(false);
    expect(shouldNotifyIncomingMessage({ ...row, receiver_id: OTHER }, ME, new Set())).toBe(false);
    expect(shouldNotifyIncomingMessage(null, ME, new Set())).toBe(false);
    expect(shouldNotifyIncomingMessage({ ...row, id: undefined }, ME, new Set())).toBe(false);
  });

  it('stays quiet while that chat is open or the sender is blocked', () => {
    setActiveChatSenderId(OTHER);
    expect(shouldNotifyIncomingMessage(row, ME, new Set())).toBe(false);
    setActiveChatSenderId(null);
    setBlockedSenderIds(new Set([OTHER]));
    expect(shouldNotifyIncomingMessage(row, ME, new Set())).toBe(false);
  });
});
