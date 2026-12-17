// Transient toolkit exercises (focus / grounding) are never read back, so
// their free-text answers must not accumulate in plaintext AsyncStorage.
// Older builds wrote unscoped `focus_*` / `grounding_*` keys; sweep them.
export const TRANSIENT_TOOLKIT_KEY_PREFIXES = ['focus_', 'grounding_'] as const;

export function transientToolkitKeys(allKeys: readonly string[]): string[] {
  return allKeys.filter((key) =>
    TRANSIENT_TOOLKIT_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)),
  );
}

/**
 * Extra device keys to remove when an account is deleted, beyond the scoped
 * journal/gratitude/chat keys the settings screen already clears: the block
 * list, transient toolkit leftovers, legacy unscoped journal keys and the
 * legacy admin marker.
 */
export function accountDeletionExtraKeys(
  userId: string,
  allKeys: readonly string[],
): string[] {
  const legacyJournalKeys = [
    'journal_text',
    'gratitude_entries',
    'journal_dark_mode',
    'journal_background',
  ];
  return [
    `blocked_users:${userId}`,
    `journal.v3.${userId}.entries`,
    `gratitude.v2.${userId}.entries`,
    'adminUser',
    ...legacyJournalKeys,
    ...transientToolkitKeys(allKeys),
  ];
}
