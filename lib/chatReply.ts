// Quote-reply: kisi message par swipe/long-press karke usi ka
// jawab bhejna. Database mein sirf reply_to (asal message ki id)
// save hota hai; quote ka text screen par loaded messages se
// milta hai, isliye purana APK (jise reply_to pata hi nahi)
// bina toote chalta rehta hai — use bas saada message dikhta hai.
import type { ChatMessage } from '@/types/Message';

export interface ReplyTarget {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sirf asli message id hi reply_to ban sakti hai. */
export function validReplyTo(value: unknown): string | null {
  return typeof value === 'string' && UUID_RE.test(value.trim())
    ? value.trim()
    : null;
}

export function toReplyTarget(
  message: Pick<ChatMessage, 'id' | 'sender_id' | 'sender_name' | 'message'>,
  ownId: string | null | undefined,
  ownName: string | null | undefined,
  partnerName: string | null | undefined,
): ReplyTarget | null {
  if (!validReplyTo(message.id)) return null;
  const mine = Boolean(ownId) && message.sender_id === ownId;
  return {
    id: message.id,
    senderId: message.sender_id,
    senderName: mine
      ? (ownName?.trim() || 'You')
      : (partnerName?.trim() || message.sender_name?.trim() || 'User'),
    text: message.message ?? '',
  };
}

/**
 * Message ke upar dikhne wala quote. Asal message loaded list mein
 * na mile (purana hai, clear ho gaya, ya dusri taraf se hata) to
 * null — quote chup-chaap gayab, message waisa hi dikhta hai.
 */
export function quoteFor(
  message: Pick<ChatMessage, 'reply_to'>,
  byId: ReadonlyMap<string, ChatMessage>,
  ownId: string | null | undefined,
  ownName: string | null | undefined,
  partnerName: string | null | undefined,
): ReplyTarget | null {
  const replyTo = validReplyTo(message.reply_to);
  if (!replyTo) return null;
  const original = byId.get(replyTo);
  if (!original) return null;
  return toReplyTarget(original, ownId, ownName, partnerName);
}

export function messagesById(
  messages: readonly ChatMessage[],
): Map<string, ChatMessage> {
  const map = new Map<string, ChatMessage>();
  for (const message of messages) map.set(message.id, message);
  return map;
}

/** Quote ek-do line mein simta rahe, poora lamba message nahi. */
export function quotePreview(text: string, maxLength = 120): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}
