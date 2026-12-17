import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage } from '@/types/Message';
import { isConversationMessage } from '@/lib/chatConversationSafety';

// Chat turant khule isliye aakhri messages phone par cache rehte hain:
// chat khulte hi cache dikhta hai, server se taaza copy peeche se aakar
// mil jaati hai. Cache sirf apne account ke naam par hai, logout par
// saaf ho jaata hai, aur dusre account ko kabhi nahi dikhta.
export const CHAT_CACHE_LIMIT = 50;
const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const chatCachePrefix = (accountId: string): string =>
  `chat.cache.v1.${accountId}.`;
export const chatCacheStorageKey = (accountId: string, contactId: string): string =>
  `${chatCachePrefix(accountId)}${contactId}`;

const memoryCache = new Map<string, ChatMessage[]>();
const memoryKey = (accountId: string, contactId: string) =>
  `${accountId}:${contactId}`;

function slim(message: ChatMessage): ChatMessage {
  return {
    id: message.id,
    sender_id: message.sender_id,
    receiver_id: message.receiver_id,
    sender_name: message.sender_name || 'User',
    sender_type: message.sender_type || 'STUDENT',
    message: message.message,
    created_at: message.created_at,
    is_read: Boolean(message.is_read),
    reply_to: message.reply_to ?? null,
  };
}

/** Sirf isi conversation ke sahi messages, purane se naye, aakhri 50. */
export function sanitizeCachedMessages(
  value: unknown,
  accountId: string,
  contactId: string,
  now: number = Date.now(),
): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((item): item is ChatMessage =>
      Boolean(item) && typeof item === 'object' &&
      typeof (item as ChatMessage).message === 'string' &&
      typeof (item as ChatMessage).created_at === 'string' &&
      Number.isFinite(Date.parse((item as ChatMessage).created_at)) &&
      now - Date.parse((item as ChatMessage).created_at) <= CACHE_MAX_AGE_MS &&
      isConversationMessage(item as ChatMessage, accountId, contactId))
    .filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .slice(-CHAT_CACHE_LIMIT)
    .map(slim);
}

/** Memory cache: chat khulte hi bina wait kiye milta hai. */
export function peekCachedMessages(
  accountId: string,
  contactId: string,
): ChatMessage[] {
  return memoryCache.get(memoryKey(accountId, contactId)) ?? [];
}

export async function loadCachedMessages(
  accountId: string,
  contactId: string,
): Promise<ChatMessage[]> {
  const inMemory = peekCachedMessages(accountId, contactId);
  if (inMemory.length > 0) return inMemory;
  try {
    const raw = await AsyncStorage.getItem(
      chatCacheStorageKey(accountId, contactId));
    if (!raw) return [];
    const parsed = sanitizeCachedMessages(
      JSON.parse(raw), accountId, contactId);
    if (parsed.length > 0) {
      memoryCache.set(memoryKey(accountId, contactId), parsed);
    }
    return parsed;
  } catch {
    return [];
  }
}

export function saveCachedMessages(
  accountId: string,
  contactId: string,
  messages: readonly ChatMessage[],
): void {
  const clean = sanitizeCachedMessages(
    [...messages], accountId, contactId);
  if (clean.length === 0) return;
  memoryCache.set(memoryKey(accountId, contactId), clean);
  void AsyncStorage.setItem(
    chatCacheStorageKey(accountId, contactId),
    JSON.stringify(clean),
  ).catch(() => undefined);
}

/** Inbox ke paas pehle se aaye messages se har chat ka cache bhar do,
 *  taaki pehli baar chat kholne par bhi turant dikhe. */
export function seedChatCacheFromInbox(
  accountId: string,
  messages: readonly ChatMessage[],
): void {
  const byContact = new Map<string, ChatMessage[]>();
  for (const message of messages) {
    const contactId = message.sender_id === accountId
      ? message.receiver_id : message.sender_id;
    if (!contactId || contactId === accountId) continue;
    const list = byContact.get(contactId) ?? [];
    list.push(message);
    byContact.set(contactId, list);
  }
  byContact.forEach((list, contactId) => {
    saveCachedMessages(accountId, contactId, list);
  });
}

export async function clearCachedConversation(
  accountId: string,
  contactId: string,
): Promise<void> {
  memoryCache.delete(memoryKey(accountId, contactId));
  try {
    await AsyncStorage.removeItem(chatCacheStorageKey(accountId, contactId));
  } catch {
    // Cache saaf na ho to bhi chat clear ka cutoff messages chhupata hai.
  }
}

/** Logout par is account ka saara chat cache phone se hata do. */
export async function clearChatCacheForUser(accountId: string): Promise<void> {
  for (const key of [...memoryCache.keys()]) {
    if (key.startsWith(`${accountId}:`)) memoryCache.delete(key);
  }
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter(key => key.startsWith(chatCachePrefix(accountId)));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  } catch {
    // Best effort: cache account ke naam par hai, dusra account
    // use padh hi nahi sakta.
  }
}
