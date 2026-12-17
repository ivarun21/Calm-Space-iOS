import { chatAliasKeysForUser, chatAliasPrefix, chatAliasStorageKey } from '@/lib/chatAliasStorage';

describe('account-private chat nicknames', () => {
  it('uses a unique key for the same contact in different accounts', () => {
    expect(chatAliasStorageKey('user-a', 'contact')).not.toBe(chatAliasStorageKey('user-b', 'contact'));
  });

  it('uses the same key across chat and inbox for the same account/contact', () => {
    expect(chatAliasStorageKey('user-a', 'contact')).toBe(chatAliasPrefix('user-a') + 'contact');
  });

  it('never writes to the historical shared contact-only key', () => {
    expect(chatAliasStorageKey('user-a', 'contact')).not.toBe('alias_contact');
  });

  it('selects only the deleted account nickname keys for cleanup', () => {
    const keys = [
      chatAliasStorageKey('user-a', 'contact'),
      chatAliasStorageKey('user-b', 'contact'),
      'journal.v2.user-a.journal_text',
      'alias_contact',
    ];
    expect(chatAliasKeysForUser('user-a', keys)).toEqual([chatAliasStorageKey('user-a', 'contact')]);
  });
});
