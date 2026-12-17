import { mapApiError } from '@/lib/errorHandler';

describe('booking API error mapping', () => {
  it('reads the HTTP status from a Supabase FunctionsHttpError response', () => {
    const result = mapApiError({
      message: 'Edge Function returned a non-2xx status code',
      context: { status: 409 },
    });
    expect(result.code).toBe(409);
    expect(result.userMessage).toContain('another slot');
  });

  it('explains missing student profile fields', () => {
    const result = mapApiError({ context: { status: 422 } });
    expect(result.code).toBe(422);
    expect(result.userMessage).toContain('registration number');
  });

  it('prompts for sign-in when the session expires', () => {
    const result = mapApiError({ status: 401 });
    expect(result.code).toBe(401);
    expect(result.userMessage).toContain('sign in');
  });

  it('maps a missing booking service and rate limits clearly', () => {
    expect(mapApiError({ context: { status: 404 } }).userMessage).toContain('not available right now');
    expect(mapApiError({ context: { status: 503 } }).code).toBe(503);
    expect(mapApiError({ context: { status: 429 } }).userMessage).toContain('wait a minute');
    expect(mapApiError(new Error('INVALID_SLOT')).code).toBe(409);
  });

  it('returns a safe fallback for unknown errors', () => {
    expect(mapApiError(null).code).toBe(500);
  });

  it('does not crash on non-string messages or bare values', () => {
    expect(mapApiError({ status: 409, message: 12345 }).code).toBe(409);
    expect(mapApiError({ message: { nested: true } }).message).toBe('Unknown error');
    expect(mapApiError({ message: ['SLOT_ALREADY_BOOKED'] }).code).toBe(500);
    expect(mapApiError('SLOT_ALREADY_BOOKED').code).toBe(409);
    expect(mapApiError(42).code).toBe(500);
    expect(mapApiError(undefined).code).toBe(500);
    expect(mapApiError({ status: '409', message: 'x' }).code).toBe(500);
  });
});
