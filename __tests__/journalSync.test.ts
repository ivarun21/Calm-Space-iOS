import {
  fetchRemoteJournal, fromGratitudeRow, fromJournalRow, mergeJournalEntries,
  pushJournalEntries, syncGratitudeDay, toGratitudeRow, toJournalRow,
} from '@/lib/journalSync';

/** Minimal supabase-shaped fake: chainable, thenable query builder. */
function fakeClient(results: Record<string, { data: unknown; error: unknown }>) {
  const upserts: { table: string; rows: unknown }[] = [];
  const client = {
    from(table: string) {
      const chain: Record<string, unknown> = {
        select: () => chain, eq: () => chain, order: () => chain,
        limit: () => chain, delete: () => chain,
        upsert: (rows: unknown) => {
          upserts.push({ table, rows });
          return Promise.resolve({ error: null });
        },
        then: (resolve: (v: unknown) => void) =>
          resolve(results[table] ?? { data: [], error: null }),
      };
      return chain;
    },
  };
  return { client: client as never, upserts };
}

describe('journal server sync mapping', () => {
  it('maps journal entries to owner rows and back', () => {
    const row = toJournalRow('u1', {
      date: '2026-12-16', text: 'aaj ka din', updatedAt: '2026-12-16T10:00:00.000Z',
    });
    expect(row).toEqual({
      user_id: 'u1', entry_date: '2026-12-16', text: 'aaj ka din',
      content: 'aaj ka din', updated_at: '2026-12-16T10:00:00.000Z',
    });
    expect(fromJournalRow(row)?.text).toBe('aaj ka din');
    expect(fromJournalRow({ entry_date: '2026-12-16', text: '  ' })).toBeNull();
  });

  it('maps gratitude entries to owner rows and back', () => {
    const row = toGratitudeRow('u1', {
      id: 'g', date: '2026-12-16', items: ['Family'],
      timestamp: '2026-12-16T10:00:00.000Z',
    });
    expect(row.items).toEqual(['Family']);
    expect(fromGratitudeRow(row)?.items).toEqual(['Family']);
    expect(fromGratitudeRow({ entry_date: '2026-12-16', items: [] })).toBeNull();
  });

  it('newer copy of a day wins, nothing dropped', () => {
    const local = [{ date: '2026-12-16', text: 'new', updatedAt: '2026-12-16T12:00:00.000Z' }];
    const remote = [
      { date: '2026-12-16', text: 'old', updatedAt: '2026-12-16T09:00:00.000Z' },
      { date: '2026-12-15', text: 'kal', updatedAt: '2026-12-15T09:00:00.000Z' },
    ];
    const merged = mergeJournalEntries(local, remote);
    expect(merged.map((e) => e.text)).toEqual(['new', 'kal']);
  });

  it('fetch failure throws instead of looking like no remote entries', async () => {
    const journalErr = fakeClient({
      journal_entries: { data: null, error: new Error('offline') },
    });
    await expect(fetchRemoteJournal('u1', journalErr.client)).rejects.toThrow('offline');
    const gratitudeErr = fakeClient({
      gratitude_entries: { data: null, error: new Error('rls') },
    });
    await expect(fetchRemoteJournal('u1', gratitudeErr.client)).rejects.toThrow('rls');
  });

  it('blank gratitude never upserts over an existing server entry', async () => {
    const { client, upserts } = fakeClient({});
    await syncGratitudeDay('u1', {
      id: 'g', date: '2026-12-16', items: ['', '  '],
      timestamp: '2026-12-16T10:00:00.000Z',
    }, client);
    await pushJournalEntries('u1', [], [{
      id: 'g', date: '2026-12-16', items: [],
      timestamp: '2026-12-16T10:00:00.000Z',
    }], client);
    expect(upserts).toEqual([]);
  });
});
