import {
  normalizeChatSenderType,
  sendChatMessage,
  type ChatInsertFn,
} from '@/lib/sendChatMessage';
import type { ChatMessage } from '@/types/Message';

const input = {
  senderId: 'sender-1',
  receiverId: 'receiver-1',
  senderName: 'Varun',
  senderType: 'PEER',
  message: 'hello',
  id: 'msg-1',
};

function savedRow(payload: Record<string, unknown>): ChatMessage {
  return {
    id: String(payload.id),
    sender_id: String(payload.sender_id),
    receiver_id: String(payload.receiver_id),
    sender_name: String(payload.sender_name ?? 'User'),
    sender_type: 'PEER',
    message: String(payload.message),
    created_at: '2026-12-16T00:00:00.000Z',
  };
}

describe('sendChatMessage', () => {
  it('normalizes sender type and falls back safely', () => {
    expect(normalizeChatSenderType('peer')).toBe('PEER');
    expect(normalizeChatSenderType(' ADMIN ')).toBe('ADMIN');
    expect(normalizeChatSenderType('whatever')).toBe('STUDENT');
    expect(normalizeChatSenderType(null)).toBe('STUDENT');
  });

  it('sends full details first and confirms the saved row', async () => {
    const insert: ChatInsertFn = jest.fn(async (payload) => ({
      data: savedRow(payload),
      error: null,
    }));
    const result = await sendChatMessage(insert, input);
    expect(result.outcome).toBe('confirmed');
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'msg-1',
        sender_type: 'PEER',
        sender_name: 'Varun',
      }),
    );
  });

  it('retries with minimal details when extra columns are rejected', async () => {
    // Enum mein PEER value na ho to pehli koshish 22P02 se girti hai.
    const insert: ChatInsertFn = jest
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: '22P02', message: 'invalid input value for enum' },
      })
      .mockImplementationOnce(async (payload: Record<string, unknown>) => ({
        data: savedRow(payload),
        error: null,
      }));
    const result = await sendChatMessage(insert, input);
    expect(result.outcome).toBe('confirmed');
    expect(insert).toHaveBeenCalledTimes(2);
    const secondPayload = (insert as jest.Mock).mock.calls[1][0];
    expect(secondPayload).toEqual({
      id: 'msg-1',
      sender_id: 'sender-1',
      receiver_id: 'receiver-1',
      message: 'hello',
    });
  });

  it('treats a duplicate id as already sent, never a second copy', async () => {
    const insert: ChatInsertFn = jest
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: 'PGRST000', message: 'network' },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: '23505', message: 'duplicate key' },
      });
    const result = await sendChatMessage(insert, input);
    expect(result.outcome).toBe('sent-unreturned');
    expect(result.data).toBeNull();
  });

  it('reports failure only after both attempts fail', async () => {
    const insert: ChatInsertFn = jest.fn(async () => ({
      data: null,
      error: { code: '42501', message: 'row-level security' },
    }));
    const result = await sendChatMessage(insert, input);
    expect(result.outcome).toBe('failed');
    expect(result.errorCode).toBe('42501');
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it('sends reply_to with the quote when replying', async () => {
    const replyTo = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const insert: ChatInsertFn = jest.fn(async (payload) => ({
      data: { ...savedRow(payload), reply_to: replyTo },
      error: null,
    }));
    const result = await sendChatMessage(insert, { ...input, replyTo });
    expect(result.outcome).toBe('confirmed');
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ reply_to: replyTo }),
    );
  });

  it('drops the quote but still sends when reply_to is rejected', async () => {
    // Migration live na ho to reply_to column reject hota hai;
    // message quote ke bina phir bhi jana chahiye.
    const insert: ChatInsertFn = jest
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: 'PGRST204', message: 'reply_to column not found' },
      })
      .mockImplementationOnce(async (payload: Record<string, unknown>) => ({
        data: savedRow(payload),
        error: null,
      }));
    const result = await sendChatMessage(insert, {
      ...input,
      replyTo: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    });
    expect(result.outcome).toBe('confirmed');
    expect(insert).toHaveBeenCalledTimes(2);
    const secondPayload = (insert as jest.Mock).mock.calls[1][0];
    expect(secondPayload.reply_to).toBeUndefined();
    expect(secondPayload.id).toBe('msg-1');
  });

  it('ignores a junk reply id instead of failing the send', async () => {
    const insert: ChatInsertFn = jest.fn(async (payload) => ({
      data: savedRow(payload),
      error: null,
    }));
    const result = await sendChatMessage(insert, { ...input, replyTo: 'temp_9' });
    expect(result.outcome).toBe('confirmed');
    expect(insert).toHaveBeenCalledTimes(1);
    const payload = (insert as jest.Mock).mock.calls[0][0];
    expect(payload.reply_to).toBeUndefined();
  });

  it('does not retry when a different row came back', async () => {
    const insert: ChatInsertFn = jest.fn(async (payload) => ({
      data: { ...savedRow(payload), message: 'other' },
      error: null,
    }));
    const result = await sendChatMessage(insert, input);
    expect(result.outcome).toBe('failed');
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
