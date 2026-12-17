import {
  journalExportText, mergeGratitudeEntries, migrateLegacyJournalText,
  parseGratitudeEntries, searchJournalEntries, upsertJournalEntry,
} from '@/lib/journalEntries';

describe('dated journal entries', () => {
  it('upserts per day and removes empty days', () => {
    let entries = upsertJournalEntry([], '2026-12-14', 'hello');
    entries = upsertJournalEntry(entries, '2026-12-13', 'older');
    expect(entries.map((e) => e.date)).toEqual(['2026-12-14', '2026-12-13']);
    expect(upsertJournalEntry(entries, '2026-12-14', '  ')).toHaveLength(1);
  });
  it('migrates the legacy blob once, without overwriting entries', () => {
    expect(migrateLegacyJournalText([], 'old text', '2026-12-14')[0].text).toBe('old text');
    const existing = upsertJournalEntry([], '2026-12-14', 'new');
    expect(migrateLegacyJournalText(existing, 'old text', '2026-12-14')[0].text).toBe('new');
  });
  it('searches date and text', () => {
    const entries = upsertJournalEntry(upsertJournalEntry([], '2026-12-14', 'Exam day'), '2026-12-13', 'Rest');
    expect(searchJournalEntries(entries, 'exam')).toHaveLength(1);
    expect(searchJournalEntries(entries, '2026-12-13')).toHaveLength(1);
  });
});

describe('unified gratitude', () => {
  it('parses both old shapes and merges without losing items', () => {
    const journal = parseGratitudeEntries(JSON.stringify([{ date: '2026-12-14', items: ['Family'] }]));
    const toolkit = parseGratitudeEntries(JSON.stringify([
      { id: 'x', date: '2026-12-14', items: ['family', 'Friends'], timestamp: '2026-12-14T10:00:00.000Z' },
      { id: 'y', date: '2026-12-13', items: ['Sun'], timestamp: '2026-12-13T10:00:00.000Z' },
    ]));
    const merged = mergeGratitudeEntries(journal, toolkit);
    expect(merged).toHaveLength(2);
    expect(merged[0].items).toEqual(['Family', 'Friends']);
  });
  it('exports journal and gratitude together', () => {
    const text = journalExportText(
      upsertJournalEntry([], '2026-12-14', 'hello'),
      parseGratitudeEntries(JSON.stringify([{ date: '2026-12-14', items: ['Family'] }])),
    );
    expect(text).toContain('2026-12-14');
    expect(text).toContain('Family');
  });
});
