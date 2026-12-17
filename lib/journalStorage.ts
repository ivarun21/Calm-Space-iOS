// Journal local data is device-only and belongs to the authenticated account.
// These keys are scoped for isolation, not encrypted; avoid using them as an
// authorization substitute for Supabase RLS or secure encrypted storage.
export const LEGACY_JOURNAL_KEYS = [
  'journal_text',
  'gratitude_entries',
  'journal_dark_mode',
  'journal_background',
] as const;

export type JournalField = typeof LEGACY_JOURNAL_KEYS[number];

export const journalStorageKey = (userId: string, field: JournalField): string =>
  `journal.v2.${userId}.${field}`;

export const journalStorageKeys = (userId: string): string[] =>
  LEGACY_JOURNAL_KEYS.map(field => journalStorageKey(userId, field));

/** Local toolkit gratitude entries are scoped to the authenticated user ID. */
export const toolkitGratitudeKey = (userId: string): string =>
  'gratitude.v2.' + userId + '.entries';

/** Previous app versions keyed entries by a registration number. */
export const legacyToolkitGratitudeKey = (registrationNumber: string): string =>
  'gratitude_entries_' + registrationNumber;

/** Dated journal entries (v3); the v2 blob stays as a read-only backup. */
export const journalEntriesKey = (userId: string): string =>
  `journal.v3.${userId}.entries`;

/** One gratitude store for journal + toolkit (the journal-scoped key). */
export const unifiedGratitudeKey = (userId: string): string =>
  journalStorageKey(userId, 'gratitude_entries');
