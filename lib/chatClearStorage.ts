import type { ChatMessage } from '@/types/Message';

// Clear Chat is private to one device, authenticated account and contact.
// Never delete the other participant's records from the shared messages table.
export const chatClearPrefix = (accountId: string): string =>
  `chat.clear.v1.${accountId}.`;

export const chatClearStorageKey = (accountId: string, contactId: string): string =>
  `${chatClearPrefix(accountId)}${contactId}`;

export const chatClearKeysForUser = (
  accountId: string,
  existingKeys: readonly string[],
): string[] => existingKeys.filter(key => key.startsWith(chatClearPrefix(accountId)));

/** Invalid/corrupt markers are ignored; callers must not mistake them for deletion. */
export function parseChatClearCutoff(value: string | null): number | null {
  if (value === null || !/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const milliseconds = Number(value);
  return Number.isSafeInteger(milliseconds) ? milliseconds : null;
}

/** Suppress any message created at or before a user's local clear marker. */
export function isMessageVisibleAfterClear(
  message: Pick<ChatMessage, 'created_at'>,
  cutoff: number | null,
): boolean {
  if (cutoff === null) return true;
  const timestamp = typeof message?.created_at === 'string'
    ? Date.parse(message.created_at) : NaN;
  return Number.isFinite(timestamp) && timestamp > cutoff;
}

/** Build contact -> cutoff map from AsyncStorage entries for one account. */
export function parseChatClearCutoffs(
  accountId: string,
  entries: readonly (readonly [string, string | null])[],
): Map<string, number> {
  const prefix = chatClearPrefix(accountId);
  const cutoffs = new Map<string, number>();
  for (const [key, value] of entries) {
    if (!key.startsWith(prefix)) continue;
    const contactId = key.slice(prefix.length);
    const cutoff = parseChatClearCutoff(value);
    if (contactId && cutoff !== null) cutoffs.set(contactId, cutoff);
  }
  return cutoffs;
}
