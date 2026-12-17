import { journalStorageKey, journalStorageKeys, LEGACY_JOURNAL_KEYS, toolkitGratitudeKey, legacyToolkitGratitudeKey } from '@/lib/journalStorage';

describe('private journal local key scoping', () => {
  it('isolates the same field between two accounts', () => {
    expect(journalStorageKey('user-one', 'journal_text')).not.toBe(
      journalStorageKey('user-two', 'journal_text')
    );
  });

  it('includes every journal field in account deletion cleanup', () => {
    const keys = journalStorageKeys('user-one');
    expect(keys).toHaveLength(LEGACY_JOURNAL_KEYS.length);
    expect(keys).toContain('journal.v2.user-one.gratitude_entries');
  });

  it('never uses a legacy unscoped field for a new write', () => {
    expect(journalStorageKeys('user-one')).not.toContain('journal_text');
    expect(journalStorageKeys('user-one')).not.toContain('gratitude_entries');
  });
});

describe('toolkit gratitude account isolation', () => {
  it('uses different keys for different authenticated accounts', () => {
    expect(toolkitGratitudeKey('user-one')).not.toBe(toolkitGratitudeKey('user-two'));
  });
  it('never reuses the legacy registration-based key for new writes', () => {
    expect(toolkitGratitudeKey('user-one')).not.toBe(legacyToolkitGratitudeKey('123'));
  });
});
