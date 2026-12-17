jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
    getAllKeys: jest.fn(async () => []),
    multiRemove: jest.fn(async () => undefined),
  },
}));

import * as fs from 'fs';
import * as path from 'path';
import {
  chatCacheStorageKey,
  sanitizeCachedMessages,
  CHAT_CACHE_LIMIT,
} from '@/lib/chatMessageCache';
import { keyboardComposerInset } from '@/lib/useComposerPadding';
import type { ChatMessage } from '@/types/Message';

// Varun 16 Dec 2026: chat khulte hi messages turant dikhein, bheja
// message turant dikhe, aur input/send keyboard ke upar rahein.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const msg = (id: string, sender: string, receiver: string, at: string): ChatMessage => ({
  id, sender_id: sender, receiver_id: receiver, sender_name: 'A',
  sender_type: 'STUDENT', message: `m-${id}`, created_at: at, is_read: true,
});

describe('chat message cache', () => {
  const now = Date.parse('2026-12-16T10:00:00Z');

  it('cache key account ke naam par hai', () => {
    expect(chatCacheStorageKey('me', 'you')).toBe('chat.cache.v1.me.you');
    expect(chatCacheStorageKey('other', 'you')).not.toBe(
      chatCacheStorageKey('me', 'you'));
  });

  it('sirf isi conversation ke messages, kram mein, aakhri 50', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      msg(String(i), 'me', 'you',
        new Date(now - (60 - i) * 1000).toISOString()));
    const mixed = [
      ...many,
      msg('x', 'me', 'someone-else', new Date(now).toISOString()),
      msg('y', 'stranger', 'you', new Date(now).toISOString()),
      msg('0', 'me', 'you', new Date(now).toISOString()),
    ];
    const clean = sanitizeCachedMessages(mixed, 'me', 'you', now);
    expect(clean).toHaveLength(CHAT_CACHE_LIMIT);
    expect(clean[0].id).toBe('10');
    expect(clean[clean.length - 1].id).toBe('59');
  });

  it('purana ya kharab cache nahi dikhta', () => {
    const old = msg('old', 'me', 'you',
      new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString());
    expect(sanitizeCachedMessages([old], 'me', 'you', now)).toEqual([]);
    expect(sanitizeCachedMessages('garbage', 'me', 'you', now)).toEqual([]);
    expect(sanitizeCachedMessages(null, 'me', 'you', now)).toEqual([]);
  });
});

describe('keyboard ke upar composer', () => {
  it('edge-to-edge: window chhoti nahi hui to poori keyboard unchai', () => {
    expect(keyboardComposerInset({
      keyboardHeight: 300, baselineHeight: 800, currentHeight: 800,
    })).toBe(300);
  });

  it('purana resize: window pehle hi chhoti hai to double nahi', () => {
    expect(keyboardComposerInset({
      keyboardHeight: 300, baselineHeight: 800, currentHeight: 500,
    })).toBe(0);
  });

  it('aadha resize ho to baaki hissa hi uthao', () => {
    expect(keyboardComposerInset({
      keyboardHeight: 300, baselineHeight: 800, currentHeight: 650,
    })).toBe(150);
  });

  it('keyboard band ya kharab value par 0', () => {
    expect(keyboardComposerInset({
      keyboardHeight: 0, baselineHeight: 800, currentHeight: 800,
    })).toBe(0);
    expect(keyboardComposerInset({
      keyboardHeight: NaN, baselineHeight: 800, currentHeight: 800,
    })).toBe(0);
  });

  it('dono chat screens keyboard inset lagati hain', () => {
    const student = read('src/features/student/screens/ChatScreen.tsx');
    const expert = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(student).toContain('paddingBottom: keyboardInset');
    expect(expert).toContain('paddingBottom: keyboardInset');
    expect(student).toContain('useKeyboardComposerInset');
    expect(expert).toContain('useKeyboardComposerInset');
  });
});

describe('instant chat load', () => {
  const student = read('src/features/student/screens/ChatScreen.tsx');
  const expert = read('src/features/expert/screens/ExpertChatScreen.tsx');

  it('student chat cache pehle dikhati hai, auth roundtrip nahi', () => {
    expect(student).toContain('peekCachedMessages(owner, contact)');
    expect(student).toContain('loadCachedMessages(owner, contact)');
    // load/send ke raaste mein getUser network wait nahi bacha
    const loadSection = student.slice(
      student.indexOf('const loadChatMessages'),
      student.indexOf('const setupRealtimeSubscription'));
    expect(loadSection).not.toContain('auth.getUser');
    expect(student).not.toContain('InteractionManager');
  });

  it('expert chat profile wait nahi karti, cache pehle dikhati hai', () => {
    expect(expert).toContain('peekCachedMessages(expertId, studentId)');
    expect(expert).not.toContain('auth.getUser');
  });

  it('inbox cache bharta hai, logout cache saaf karta hai', () => {
    expect(read('src/features/student/screens/MessagesScreen.tsx'))
      .toContain('seedChatCacheFromInbox(profile.id, visibleMessages)');
    expect(read('lib/sessionLogout.ts'))
      .toContain('clearChatCacheForUser(userId)');
  });

  it('bheja message usi jagah pakka hota hai, hilta nahi', () => {
    expect(student).toContain('item.id === tempId ? data : item');
    expect(expert).toContain('item.id === tempId || item.id === data.id ? data : item');
  });
});
