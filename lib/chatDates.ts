// Chat date separators + honest presence label.
export type ChatListItem<T> =
  | { kind: 'separator'; id: string; label: string }
  | { kind: 'message'; id: string; message: T };

export function chatDateLabel(iso: string, today = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(date)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function withDateSeparators<T extends { id: string; created_at: string }>(
  messages: readonly T[],
): ChatListItem<T>[] {
  const items: ChatListItem<T>[] = [];
  let lastLabel = '';
  for (const message of messages) {
    const label = chatDateLabel(message.created_at);
    if (label && label !== lastLabel) {
      items.push({ kind: 'separator', id: `sep-${label}-${message.id}`, label });
      lastLabel = label;
    }
    items.push({ kind: 'message', id: message.id, message });
  }
  return items;
}

/**
 * Presence aakhri message se pata chalti hai: pichhle 5 minute mein
 * message aaya ho to "Online", warna "Last message …".
 */
export function presenceLabel(lastMessageAt: string | null, now = Date.now()): string {
  if (!lastMessageAt) return '';
  const ts = Date.parse(lastMessageAt);
  if (!Number.isFinite(ts)) return '';
  if (now - ts <= 5 * 60 * 1000) return 'Online';
  return `Last message ${new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}
