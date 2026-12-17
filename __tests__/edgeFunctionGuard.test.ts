import {
  bearerToken,
  createDedupe,
  createRateLimiter,
  readJsonBody,
} from '@/supabase/functions/_shared/guard';
import {
  buildDeletionSteps,
  DELETE_CONFIRMATION,
  userStoragePrefix,
} from '@/supabase/functions/_shared/deletionPlan';

const req = (body?: string, headers: Record<string, string> = {}) =>
  new Request('https://example.test/fn', {
    method: 'POST',
    headers,
    body,
  });

describe('edge function guard', () => {
  it('extracts only a well-formed bearer token', () => {
    expect(bearerToken(req(undefined, { Authorization: 'Bearer abc' }))).toBe('abc');
    expect(bearerToken(req(undefined, { Authorization: 'abc' }))).toBeNull();
    expect(bearerToken(req())).toBeNull();
  });

  it('accepts a small JSON object body', async () => {
    const result = await readJsonBody(req('{"a":1}'), 1024);
    expect(result).toEqual({ ok: true, body: { a: 1 } });
  });

  it('rejects oversized, malformed and non-object bodies', async () => {
    expect(await readJsonBody(req('{"a":"' + 'x'.repeat(2000) + '"}'), 1024))
      .toMatchObject({ ok: false, status: 413 });
    expect(await readJsonBody(req('not json'), 1024))
      .toMatchObject({ ok: false, status: 400 });
    expect(await readJsonBody(req('[1,2]'), 1024))
      .toMatchObject({ ok: false, status: 400 });
    expect(await readJsonBody(req(''), 1024)).toEqual({ ok: true, body: {} });
  });

  it('rate limits per key and resets after the window', () => {
    const limiter = createRateLimiter(2, 1000);
    expect(limiter.allow('u1', 0)).toBe(true);
    expect(limiter.allow('u1', 100)).toBe(true);
    expect(limiter.allow('u1', 200)).toBe(false);
    expect(limiter.allow('u2', 200)).toBe(true);
    expect(limiter.allow('u1', 1001)).toBe(true);
  });

  it('dedupes within the TTL only', () => {
    const first = createDedupe(1000);
    expect(first('m1', 0)).toBe(true);
    expect(first('m1', 500)).toBe(false);
    expect(first('m1', 1001)).toBe(true);
  });
});

describe('account deletion plan', () => {
  it('covers tokens, private data, content and profile last', () => {
    const steps = buildDeletionSteps('user-1', 12345);
    const tables = steps.map((s) => s.table);
    expect(tables).toEqual(expect.arrayContaining([
      'push_tokens', 'mood_entries', 'community_post', 'post_comment',
      'notifications', 'messages', 'book_request', 'expert_schedule',
      'student_schedule', 'student_locations', 'profiles',
    ]));
    expect(steps[steps.length - 1].table).toBe('profiles');
    const messages = steps.find((s) => s.table === 'messages');
    expect(messages?.filters).toEqual([
      { column: 'sender_id', value: 'user-1' },
      { column: 'receiver_id', value: 'user-1' },
    ]);
  });

  it('skips registration-keyed steps when the number is unknown', () => {
    const tables = buildDeletionSteps('user-1', null).map((s) => s.table);
    expect(tables).not.toContain('student_locations');
  });

  it('scopes storage to the user folder and requires confirmation', () => {
    expect(userStoragePrefix('user-1')).toBe('community/user-1');
    expect(DELETE_CONFIRMATION).toBe('DELETE_MY_ACCOUNT');
  });
});
