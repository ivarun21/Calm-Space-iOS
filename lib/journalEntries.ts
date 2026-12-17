// Dated journal + unified gratitude entries (device-only, per account).
export interface JournalEntry { date: string; text: string; updatedAt: string }
export interface GratitudeEntry { id: string; date: string; items: string[]; timestamp: string }

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

export function parseJournalEntries(raw: string | null | undefined): JournalEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e): e is JournalEntry => isRecord(e) &&
        typeof e.date === 'string' && typeof e.text === 'string' &&
        typeof e.updatedAt === 'string')
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch { return []; }
}

/** Insert/replace one day's entry; empty text removes that day. */
export function upsertJournalEntry(
  entries: readonly JournalEntry[], date: string, text: string, now = new Date(),
): JournalEntry[] {
  const rest = entries.filter((e) => e.date !== date);
  if (!text.trim()) return rest;
  return [{ date, text, updatedAt: now.toISOString() }, ...rest]
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** First-run migration: the old single blob becomes today's entry. */
export function migrateLegacyJournalText(
  entries: readonly JournalEntry[], legacyText: string | null | undefined, today: string,
): JournalEntry[] {
  if (entries.length > 0 || !legacyText?.trim()) return [...entries];
  return upsertJournalEntry(entries, today, legacyText);
}

export function searchJournalEntries(
  entries: readonly JournalEntry[], query: string,
): JournalEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  return entries.filter((e) =>
    e.date.includes(q) || e.text.toLowerCase().includes(q));
}

/** Accept both old shapes: journal {date,items} and toolkit {id,date,items,timestamp}. */
export function parseGratitudeEntries(raw: string | null | undefined): GratitudeEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => isRecord(e) && typeof e.date === 'string' &&
        Array.isArray(e.items) && e.items.every((i: unknown) => typeof i === 'string'))
      .map((e) => {
        const entry = e as Record<string, unknown>;
        return {
          id: typeof entry.id === 'string' ? entry.id : `gratitude-${entry.date as string}`,
          date: entry.date as string,
          items: (entry.items as string[]).filter((i) => i.trim()),
          timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : `${entry.date as string}T00:00:00.000Z`,
        };
      })
      .filter((e) => e.items.length > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch { return []; }
}

/**
 * Merge the journal and toolkit gratitude stores without losing either:
 * same-day entries union their items (case-insensitive dedupe).
 */
export function mergeGratitudeEntries(
  a: readonly GratitudeEntry[], b: readonly GratitudeEntry[],
): GratitudeEntry[] {
  const byDate = new Map<string, GratitudeEntry>();
  for (const entry of [...a, ...b]) {
    const existing = byDate.get(entry.date);
    if (!existing) { byDate.set(entry.date, { ...entry, items: [...entry.items] }); continue; }
    const seen = new Set(existing.items.map((i) => i.trim().toLowerCase()));
    for (const item of entry.items) {
      if (!seen.has(item.trim().toLowerCase())) { existing.items.push(item); seen.add(item.trim().toLowerCase()); }
    }
    if (entry.timestamp > existing.timestamp) existing.timestamp = entry.timestamp;
  }
  return [...byDate.values()].sort((x, y) => y.date.localeCompare(x.date));
}

export function journalExportText(
  entries: readonly JournalEntry[], gratitude: readonly GratitudeEntry[],
): string {
  const journal = [...entries].sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => `--- ${e.date} ---\n${e.text}`).join('\n\n');
  const thanks = gratitude.length
    ? `\n\n--- Gratitude Entries ---\n${[...gratitude].sort((a, b) => a.date.localeCompare(b.date))
        .map((e) => `${e.date}:\n${e.items.map((i) => `• ${i}`).join('\n')}`).join('\n\n')}`
    : '';
  return `My Journal\n\n${journal}${thanks}`;
}
