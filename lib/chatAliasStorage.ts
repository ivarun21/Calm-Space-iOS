// Local chat nicknames belong to an authenticated account, not to a
// globally shared contact ID. Old unscoped alias_<id> values are deliberately
// not auto-imported, because their original owner cannot be verified.
export const chatAliasPrefix = (accountId: string): string =>
  `chat.alias.v2.${accountId}.`;

export const chatAliasStorageKey = (accountId: string, contactId: string): string =>
  `${chatAliasPrefix(accountId)}${contactId}`;

export const chatAliasKeysForUser = (
  accountId: string,
  existingKeys: readonly string[],
): string[] => existingKeys.filter(key => key.startsWith(chatAliasPrefix(accountId)));
