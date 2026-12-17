import {
  accountDeletionExtraKeys,
  transientToolkitKeys,
} from '../lib/localDataCleanup';

describe('localDataCleanup', () => {
  it('selects only transient toolkit keys', () => {
    const keys = [
      'focus_word-builder_123',
      'grounding_54321_456',
      'grounding_world_789',
      'journal.v2.user-1.journal_text',
      'gratitude.v2.user-1.entries',
      'blocked_users:user-1',
    ];
    expect(transientToolkitKeys(keys)).toEqual([
      'focus_word-builder_123',
      'grounding_54321_456',
      'grounding_world_789',
    ]);
  });

  it('builds the full extra deletion list for an account', () => {
    const keys = ['focus_scanner_1', 'journal.v2.user-1.journal_text'];
    expect(accountDeletionExtraKeys('user-1', keys)).toEqual([
      'blocked_users:user-1',
      'journal.v3.user-1.entries',
      'gratitude.v2.user-1.entries',
      'adminUser',
      'journal_text',
      'gratitude_entries',
      'journal_dark_mode',
      'journal_background',
      'focus_scanner_1',
    ]);
  });
});
