/**
 * Report/block safety tests.
 * Supabase and AsyncStorage are mocked: no live data is touched.
 */
const mockStore = new Map<string, string>();
const mockFrom = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { from: (...args: unknown[]) => mockFrom(...args) },
  SUPABASE_URL: 'https://example.supabase.co',
}));

import {
  blockUser,
  filterBlockedContent,
  loadBlockedIds,
  parseBlockedIds,
  submitReport,
  unblockUser,
  validateReportInput,
} from '@/lib/userSafety';

const VIEWER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const THIRD = '33333333-3333-4333-8333-333333333333';

/** Chainable supabase query stub resolving to the given result. */
function queryStub(result: { data?: unknown; error?: unknown }) {
  const stub: Record<string, jest.Mock> = {};
  for (const method of ['select', 'eq', 'insert', 'delete']) {
    stub[method] = jest.fn(() => stub);
  }
  stub.then = jest.fn((resolve: (value: unknown) => void) => resolve(result));
  return stub;
}

beforeEach(() => {
  mockStore.clear();
  mockFrom.mockReset();
});

describe('validateReportInput', () => {
  it('accepts a well-formed report', () => {
    expect(
      validateReportInput({
        reporterId: VIEWER,
        targetType: 'post',
        targetId: 'post-1',
        reportedUserId: OTHER,
        reason: 'Spam or scam',
      }),
    ).toBeNull();
  });

  it('rejects self-reports and bad reporters', () => {
    expect(
      validateReportInput({
        reporterId: VIEWER,
        targetType: 'user',
        targetId: VIEWER,
        reportedUserId: VIEWER,
        reason: 'Other',
      }),
    ).toMatch(/own content/);
    expect(
      validateReportInput({
        reporterId: 'not-a-uuid',
        targetType: 'post',
        targetId: 'post-1',
        reason: 'Other',
      }),
    ).toMatch(/Sign in/);
  });
});

describe('filterBlockedContent', () => {
  it('hides blocked authors but never own or anonymous content', () => {
    const items = [
      { id: '1', author_id: OTHER },
      { id: '2', author_id: VIEWER },
      { id: '3', author_id: THIRD },
      { id: '4', author_id: null },
    ];
    const visible = filterBlockedContent(items, new Set([OTHER, VIEWER]), VIEWER);
    expect(visible.map((item) => item.id)).toEqual(['2', '3', '4']);
  });
});

describe('parseBlockedIds', () => {
  it('keeps only valid uuids and survives corrupt data', () => {
    expect([...parseBlockedIds(JSON.stringify([OTHER, 'junk', 42]))]).toEqual([OTHER]);
    expect(parseBlockedIds('not json').size).toBe(0);
    expect(parseBlockedIds(null).size).toBe(0);
  });
});

describe('block / unblock (pre-migration fail-safe)', () => {
  it('blocks on device even when the server table is missing', async () => {
    mockFrom.mockImplementation(() =>
      queryStub({ error: { message: 'relation "user_blocks" does not exist' } }),
    );
    await expect(blockUser(VIEWER, OTHER)).resolves.toBe(true);
    const ids = await loadBlockedIds(VIEWER);
    expect(ids.has(OTHER)).toBe(true);

    await expect(unblockUser(VIEWER, OTHER)).resolves.toBe(true);
    expect((await loadBlockedIds(VIEWER)).has(OTHER)).toBe(false);
  });

  it('merges server blocks with device blocks', async () => {
    mockFrom.mockImplementation((table: string) =>
      table === 'user_blocks'
        ? queryStub({ data: [{ blocked_id: THIRD }], error: null })
        : queryStub({ error: null }),
    );
    await blockUser(VIEWER, OTHER);
    const ids = await loadBlockedIds(VIEWER);
    expect([...ids].sort()).toEqual([OTHER, THIRD].sort());
  });

  it('returns false on a real server error but keeps the device block', async () => {
    mockFrom.mockImplementation(() =>
      queryStub({ error: { code: '42501', message: 'row-level security policy' } }),
    );
    await expect(blockUser(VIEWER, OTHER)).resolves.toBe(false);
    // Device list still hides the author immediately.
    expect((await loadBlockedIds(VIEWER)).has(OTHER)).toBe(true);
  });

  it('treats an already-blocked duplicate as success', async () => {
    mockFrom.mockImplementation(() =>
      queryStub({ error: { code: '23505', message: 'duplicate key' } }),
    );
    await expect(blockUser(VIEWER, OTHER)).resolves.toBe(true);
  });

  it('returns false when the server unblock fails', async () => {
    mockFrom.mockImplementation(() => queryStub({ error: null }));
    await expect(blockUser(VIEWER, OTHER)).resolves.toBe(true);
    mockFrom.mockImplementation(() =>
      queryStub({ error: { code: '42501', message: 'row-level security policy' } }),
    );
    await expect(unblockUser(VIEWER, OTHER)).resolves.toBe(false);
  });

  it('refuses self-block and invalid ids', async () => {
    await expect(blockUser(VIEWER, VIEWER)).resolves.toBe(false);
    await expect(blockUser(VIEWER, 'nope')).resolves.toBe(false);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe('submitReport', () => {
  it('inserts into content_reports when available', async () => {
    const insert = jest.fn((_rows: Record<string, unknown>[]) => queryStub({ error: null }));
    mockFrom.mockImplementation(() => ({ insert }));
    await expect(
      submitReport({
        reporterId: VIEWER,
        targetType: 'comment',
        targetId: 'comment-9',
        reportedUserId: OTHER,
        reason: 'Harassment or bullying',
      }),
    ).resolves.toBe(true);
    expect(mockFrom).toHaveBeenCalledWith('content_reports');
    const row = insert.mock.calls[0][0][0];
    expect(row).toMatchObject({
      reporter_id: VIEWER,
      reported_user_id: OTHER,
      target_type: 'comment',
      target_id: 'comment-9',
    });
  });

  it('falls back to the admin help table pre-migration, without content text', async () => {
    const helpInsert = jest.fn((_rows: Record<string, unknown>[]) => queryStub({ error: null }));
    mockFrom.mockImplementation((table: string) =>
      table === 'content_reports'
        ? { insert: jest.fn(() => queryStub({ error: { message: 'missing' } })) }
        : { insert: helpInsert },
    );
    await expect(
      submitReport({
        reporterId: VIEWER,
        targetType: 'post',
        targetId: 'post-1',
        reportedUserId: OTHER,
        reason: 'Spam or scam',
      }),
    ).resolves.toBe(true);
    const message = helpInsert.mock.calls[0][0][0].message as string;
    expect(message).toContain('[Content report]');
    expect(message).toContain('target=post-1');
  });

  it('returns false when both routes fail', async () => {
    mockFrom.mockImplementation(() => ({
      insert: jest.fn(() => queryStub({ error: { message: 'down' } })),
    }));
    await expect(
      submitReport({
        reporterId: VIEWER,
        targetType: 'user',
        targetId: OTHER,
        reportedUserId: OTHER,
        reason: 'Other',
      }),
    ).resolves.toBe(false);
  });
});
