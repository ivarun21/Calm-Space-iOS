import {
  messagesById,
  quoteFor,
  quotePreview,
  toReplyTarget,
  validReplyTo,
} from '@/lib/chatReply';
import type { ChatMessage } from '@/types/Message';

const ME = '11111111-1111-4111-8111-111111111111';
const THEM = '22222222-2222-4222-8222-222222222222';
const MSG1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MSG2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function msg(partial: Partial<ChatMessage>): ChatMessage {
  return {
    id: MSG1,
    sender_id: THEM,
    receiver_id: ME,
    sender_name: 'Partner',
    sender_type: 'STUDENT',
    message: 'hello',
    created_at: '2026-12-16T00:00:00.000Z',
    ...partial,
  };
}

describe('chatReply', () => {
  it('accepts only real message ids as reply_to', () => {
    expect(validReplyTo(MSG1)).toBe(MSG1);
    expect(validReplyTo('temp_123')).toBeNull();
    expect(validReplyTo('')).toBeNull();
    expect(validReplyTo(null)).toBeNull();
    expect(validReplyTo(undefined)).toBeNull();
  });

  it('names the quoted sender: You for own, partner name for theirs', () => {
    expect(toReplyTarget(msg({}), ME, 'Varun', 'Rahul')?.senderName).toBe('Rahul');
    expect(
      toReplyTarget(msg({ sender_id: ME, receiver_id: THEM }), ME, 'Varun', 'Rahul')
        ?.senderName,
    ).toBe('Varun');
    expect(toReplyTarget(msg({ id: 'temp_1' }), ME, 'Varun', 'Rahul')).toBeNull();
  });

  it('resolves the quote from loaded messages, hides it when missing', () => {
    const original = msg({});
    const reply = msg({ id: MSG2, sender_id: ME, receiver_id: THEM, reply_to: MSG1 });
    const byId = messagesById([original, reply]);
    expect(quoteFor(reply, byId, ME, 'Varun', 'Rahul')?.text).toBe('hello');
    // Asal message loaded list mein nahi (clear/purana): quote gayab.
    expect(quoteFor(reply, messagesById([reply]), ME, 'Varun', 'Rahul')).toBeNull();
    // Saada message par quote kabhi nahi.
    expect(quoteFor(original, byId, ME, 'Varun', 'Rahul')).toBeNull();
    expect(quoteFor(msg({ reply_to: 'junk' }), byId, ME, 'Varun', 'Rahul')).toBeNull();
  });

  it('keeps the quote preview short and single-line', () => {
    expect(quotePreview('  hi\nthere  ')).toBe('hi there');
    const long = 'x'.repeat(300);
    expect(quotePreview(long).length).toBeLessThanOrEqual(120);
    expect(quotePreview(long).endsWith('…')).toBe(true);
  });
});
