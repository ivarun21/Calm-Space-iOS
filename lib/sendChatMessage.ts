import { generateIdempotencyKey } from '@/lib/idempotency';
import { classifyMessageInsert } from '@/lib/messageAccessSafety';
import { validReplyTo } from '@/lib/chatReply';
import type { ChatMessage } from '@/types/Message';

// Message bhejna ek hi koshish par nirbhar tha: sender_name /
// sender_type jaise extra column mein koi bhi dikkat (enum mein
// PEER/ADMIN value na hona, column ka naam badla hona) poora
// message gira deti thi aur "message not sent" aata tha. Ab pehli
// koshish poori details ke saath, fail ho to dusri koshish sirf
// zaroori details (sender, receiver, message) ke saath hoti hai.
// Dono koshishon mein ek hi id jaati hai, isliye pehli koshish
// asal mein save ho gayi ho to dusri duplicate nahi banati —
// unique-violation ko "bhej diya gaya" mana jata hai.

export type ChatSenderType = 'STUDENT' | 'PEER' | 'EXPERT' | 'ADMIN';

const SENDER_TYPES: ChatSenderType[] = ['STUDENT', 'PEER', 'EXPERT', 'ADMIN'];

export function normalizeChatSenderType(value: unknown): ChatSenderType {
  const upper = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return (SENDER_TYPES as string[]).includes(upper)
    ? (upper as ChatSenderType)
    : 'STUDENT';
}

export interface ChatInsertResult {
  data: ChatMessage | null;
  error: { code?: string; message?: string } | null;
}

export type ChatInsertFn = (
  payload: Record<string, unknown>,
) => Promise<ChatInsertResult>;

export interface SendChatMessageInput {
  senderId: string;
  receiverId: string;
  senderName?: string | null;
  senderType?: unknown;
  message: string;
  /** Quote-reply: asal message ki id (ho to). */
  replyTo?: string | null;
  /** Test ke liye; asal mein har message ki nayi id banti hai. */
  id?: string;
}

export interface SendChatMessageResult {
  outcome: 'confirmed' | 'sent-unreturned' | 'failed';
  data: ChatMessage | null;
  id: string;
  /** Aakhri error ka code (sirf log ke liye, user ko kabhi nahi). */
  errorCode: string | null;
}

function isDuplicate(error: ChatInsertResult['error']): boolean {
  return error?.code === '23505';
}

export async function sendChatMessage(
  insert: ChatInsertFn,
  input: SendChatMessageInput,
): Promise<SendChatMessageResult> {
  const id = input.id ?? generateIdempotencyKey();
  const requested = {
    sender_id: input.senderId,
    receiver_id: input.receiverId,
    message: input.message,
  };

  const full = {
    id,
    ...requested,
    sender_name: input.senderName?.trim() || 'User',
    sender_type: normalizeChatSenderType(input.senderType),
    created_at: new Date().toISOString(),
  };
  const replyTo = validReplyTo(input.replyTo);
  const attempts: Record<string, unknown>[] = replyTo
    ? [
        { ...full, reply_to: replyTo },
        // reply_to column abhi live na ho (migration baaki) ya asal
        // message hat gaya ho to quote chhod kar message phir bhi
        // jata hai — reply ki wajah se message kabhi nahi rukta.
        full,
        { id, ...requested },
      ]
    : [
        full,
        // Minimal: extra column ki dikkat yahan nahi aati; database
        // apne default (samay, sender_type) khud bhar deta hai.
        { id, ...requested },
      ];

  let errorCode: string | null = null;
  for (const payload of attempts) {
    let result: ChatInsertResult;
    try {
      result = await insert(payload);
    } catch (error) {
      result = {
        data: null,
        error: error as { code?: string; message?: string },
      };
    }
    if (isDuplicate(result.error)) {
      // Yehi id pehle se save hai: message ja chuka hai.
      return { outcome: 'sent-unreturned', data: null, id, errorCode: null };
    }
    const outcome = classifyMessageInsert(result.error, result.data, requested);
    if (outcome !== 'failed') {
      return { outcome, data: result.data, id, errorCode: null };
    }
    errorCode = result.error?.code ?? null;
    // Row wapas aayi lekin milti nahi: kuch aur save hua hai,
    // dobara bhejna duplicate bana sakta hai — yahin ruk jao.
    if (result.data) break;
  }
  return { outcome: 'failed', data: null, id, errorCode };
}
