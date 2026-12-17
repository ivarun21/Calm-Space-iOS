import { acceptedPushTickets } from '@/supabase/functions/send-push/tickets';

describe('Expo push ticket validation', () => {
  it('accepts a complete batch of acknowledged tickets', () => {
    expect(acceptedPushTickets({
      data: [{ status: 'ok', id: 'ticket-a' }, { status: 'ok', id: 'ticket-b' }],
    }, 2)).toBe(true);
  });

  it('fails closed on per-device rejection despite HTTP success', () => {
    expect(acceptedPushTickets({
      data: [{ status: 'ok', id: 'ticket-a' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }],
    }, 2)).toBe(false);
  });

  it('fails closed when Expo supplies fewer tickets than devices', () => {
    expect(acceptedPushTickets({ data: [{ status: 'ok', id: 'ticket-a' }] }, 2)).toBe(false);
  });

  it('rejects malformed responses and batch-level errors', () => {
    expect(acceptedPushTickets(null, 1)).toBe(false);
    expect(acceptedPushTickets({ errors: [{ code: 'BAD_REQUEST' }] }, 1)).toBe(false);
  });
});
