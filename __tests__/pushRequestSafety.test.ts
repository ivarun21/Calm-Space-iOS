import {
  classifyMessagePushResponse,
  isSupportedEventPushRequest,
  isSupportedMessagePushRequest,
} from '@/lib/pushRequestSafety';

const sender = 'f7dd776c-b7ec-41a6-bbb8-10dbddc49482';
const receiver = 'b7c377d9-4327-4da6-bf42-1f74349b53b4';
const message = 'aacc039a-d5d0-401f-b8f9-a608ed58bc8e';

describe('client message push request validation', () => {
  it('only allows a single recipient linked to an authenticated message', () => {
    expect(isSupportedMessagePushRequest([receiver], {
      type: 'message', senderId: sender, messageId: message,
    })).toBe(true);
    expect(isSupportedMessagePushRequest([receiver, sender], {
      type: 'message', senderId: sender, messageId: message,
    })).toBe(false);
    expect(isSupportedMessagePushRequest([], { type: 'message', senderId: sender, messageId: message })).toBe(false);
    expect(isSupportedMessagePushRequest([sender], {
      type: 'message', senderId: sender, messageId: message,
    })).toBe(false);
  });

  it('rejects broadcasts, missing data, bad ids and arbitrary message types', () => {
    expect(isSupportedMessagePushRequest([receiver], undefined)).toBe(false);
    expect(isSupportedMessagePushRequest(['bad-id'], {
      type: 'message', senderId: sender, messageId: message,
    })).toBe(false);
    expect(isSupportedMessagePushRequest([receiver], {
      type: 'announcement', senderId: sender, messageId: message,
    })).toBe(false);
    expect(isSupportedMessagePushRequest([receiver], {
      type: 'message', senderId: sender, messageId: 'not-uuid',
    })).toBe(false);
  });

  it('recognizes Expo acceptance without interpreting it as device delivery', () => {
    expect(classifyMessagePushResponse({
      success: true, status: 'accepted', ticketCount: 2,
    })).toBe('accepted');
  });

  it('treats a legitimate no-device-token response separately', () => {
    expect(classifyMessagePushResponse({
      success: true, message: 'NO_REGISTERED_TOKENS',
    })).toBe('no_registered_tokens');
  });

  it('never treats a malformed or unconfirmed response as accepted', () => {
    for (const response of [
      null, {}, { success: true }, { success: false, status: 'accepted', ticketCount: 1 },
      { success: true, status: 'accepted', ticketCount: 0 },
      { success: true, status: 'accepted', ticketCount: '1' },
      { success: true, message: 'INVALID_REQUEST' },
      { success: true, status: 'delivered', ticketCount: 1 },
    ]) {
      expect(classifyMessagePushResponse(response)).toBe('rejected');
    }
  });

  it('supports only announcement/booking event pushes with a row id', () => {
    const id = '123e4567-e89b-42d3-a456-426614174000';
    expect(isSupportedEventPushRequest({ type: 'announcement', id })).toBe(true);
    expect(isSupportedEventPushRequest({ type: 'booking', id })).toBe(true);
    expect(isSupportedEventPushRequest({ type: 'message', id })).toBe(false);
    expect(isSupportedEventPushRequest({ type: 'booking', id: 'x' })).toBe(false);
    expect(isSupportedEventPushRequest(null)).toBe(false);
  });
});
