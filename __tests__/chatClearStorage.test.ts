import {
  chatClearPrefix,
  chatClearStorageKey,
  chatClearKeysForUser,
  parseChatClearCutoff,
  isMessageVisibleAfterClear,
  parseChatClearCutoffs,
} from '@/lib/chatClearStorage';

describe('account-specific local Clear Chat behavior', () => {
  it('isolates identical contacts across different signed-in accounts', () => {
    expect(chatClearStorageKey('account-a', 'contact-1'))
      .not.toBe(chatClearStorageKey('account-b', 'contact-1'));
  });

  it('isolates distinct contacts for the same account', () => {
    expect(chatClearStorageKey('account-a', 'contact-1'))
      .not.toBe(chatClearStorageKey('account-a', 'contact-2'));
  });

  it('cleans only the deleted account keys', () => {
    const a = chatClearStorageKey('account-a', 'contact-1');
    const b = chatClearStorageKey('account-b', 'contact-1');
    const unrelated = 'chat.alias.v2.account-a.contact-1';
    expect(chatClearKeysForUser('account-a', [a,b,unrelated])).toEqual([a]);
    expect(a.startsWith(chatClearPrefix('account-a'))).toBe(true);
  });

  it('parses persisted epoch milliseconds and rejects corrupted storage', () => {
    expect(parseChatClearCutoff('1760000000000')).toBe(1760000000000);
    expect(parseChatClearCutoff(null)).toBeNull();
    expect(parseChatClearCutoff('garbage')).toBeNull();
    expect(parseChatClearCutoff('1e12')).toBeNull();
    expect(parseChatClearCutoff('-1')).toBeNull();
    expect(parseChatClearCutoff('9999999999999999999999')).toBeNull();
  });

  it('hides old and boundary messages without deleting server records', () => {
    const cutoff = Date.parse('2026-12-14T10:00:00.000Z');
    expect(isMessageVisibleAfterClear({ created_at: '2026-12-14T09:59:00.000Z' }, cutoff)).toBe(false);
    expect(isMessageVisibleAfterClear({ created_at: '2026-12-14T10:00:00.000Z' }, cutoff)).toBe(false);
    expect(isMessageVisibleAfterClear({ created_at: '2026-12-14T10:01:00.000Z' }, cutoff)).toBe(true);
  });

  it('shows all messages for accounts that have never cleared this chat', () => {
    expect(isMessageVisibleAfterClear({ created_at: '2026-01-01T00:00:00.000Z' }, null)).toBe(true);
  });

  it('does not resurrect malformed timestamps after an existing clear', () => {
    expect(isMessageVisibleAfterClear({ created_at: 'invalid' }, Date.now())).toBe(false);
  });
});

describe('inbox local-hide cutoffs', () => {
  it('builds a contact map for one account only', () => {
    const entries: [string, string | null][] = [
      [chatClearStorageKey('account-a', 'contact-1'), '1760000000000'],
      [chatClearStorageKey('account-b', 'contact-2'), '1760000000000'],
      [chatClearStorageKey('account-a', 'contact-3'), 'garbage'],
      ['unrelated', '1760000000000'],
    ];
    const cutoffs = parseChatClearCutoffs('account-a', entries);
    expect([...cutoffs.entries()]).toEqual([['contact-1', 1760000000000]]);
  });
});
