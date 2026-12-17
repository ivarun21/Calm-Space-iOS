// Journal + gratitude server sync (owner-only tables).
// Local storage stays the offline copy; every save also goes to
// journal_entries / gratitude_entries so the data reaches the
// database and follows the account to a new phone. Rows are
// private: RLS lets only the owner read or write them.
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import {
  mergeGratitudeEntries,
  type GratitudeEntry,
  type JournalEntry,
} from '@/lib/journalEntries';

export interface JournalRow {
  user_id: string;
  entry_date: string;
  text: string;
  // Purani table mein content NOT NULL hai; dono bhejo taaki save
  // migration se pehle bhi chal jaye.
  content: string;
  updated_at: string;
}

export interface GratitudeRow {
  user_id: string;
  entry_date: string;
  items: string[];
  updated_at: string;
}

export const toJournalRow = (userId: string, entry: JournalEntry): JournalRow => ({
  user_id: userId,
  entry_date: entry.date,
  text: entry.text,
  content: entry.text,
  updated_at: entry.updatedAt,
});

export const fromJournalRow = (row: Partial<JournalRow>): JournalEntry | null => {
  const text = typeof row.text === 'string' && row.text.trim()
    ? row.text
    : (typeof row.content === 'string' ? row.content : '');
  return typeof row.entry_date === 'string' && text.trim()
    ? {
        date: row.entry_date.slice(0, 10),
        text,
        updatedAt: typeof row.updated_at === 'string'
          ? row.updated_at : `${row.entry_date.slice(0, 10)}T00:00:00.000Z`,
      }
    : null;
};

export const toGratitudeRow = (userId: string, entry: GratitudeEntry): GratitudeRow => ({
  user_id: userId,
  entry_date: entry.date,
  items: entry.items,
  updated_at: entry.timestamp,
});

export const fromGratitudeRow = (row: Partial<GratitudeRow>): GratitudeEntry | null =>
  typeof row.entry_date === 'string' && Array.isArray(row.items) &&
  row.items.some((i) => typeof i === 'string' && i.trim())
    ? {
        id: `gratitude-${row.entry_date.slice(0, 10)}`,
        date: row.entry_date.slice(0, 10),
        items: row.items.filter((i): i is string => typeof i === 'string' && !!i.trim()),
        timestamp: typeof row.updated_at === 'string'
          ? row.updated_at : `${row.entry_date.slice(0, 10)}T00:00:00.000Z`,
      }
    : null;

/** Newer copy of a day wins; nothing is dropped from either side. */
export function mergeJournalEntries(
  local: readonly JournalEntry[],
  remote: readonly JournalEntry[],
): JournalEntry[] {
  const byDate = new Map<string, JournalEntry>();
  for (const entry of [...remote, ...local]) {
    const existing = byDate.get(entry.date);
    if (!existing || entry.updatedAt >= existing.updatedAt) byDate.set(entry.date, entry);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

type Client = typeof supabase;

/**
 * Fetch own journal + gratitude rows. Throws on any failure: an
 * error must never look like "no remote entries", or callers would
 * push stale local copies over newer server ones.
 */
export async function fetchRemoteJournal(
  userId: string,
  client: Client = supabase,
): Promise<{ journal: JournalEntry[]; gratitude: GratitudeEntry[] }> {
  const [journal, gratitude] = await Promise.all([
    client.from('journal_entries')
      .select('user_id, entry_date, text, content, updated_at')
      .eq('user_id', userId).order('entry_date', { ascending: false }).limit(1000),
    client.from('gratitude_entries')
      .select('user_id, entry_date, items, updated_at')
      .eq('user_id', userId).order('entry_date', { ascending: false }).limit(1000),
  ]);
  if (journal.error) throw journal.error;
  if (gratitude.error) throw gratitude.error;
  return {
    journal: (journal.data ?? [])
      .map((r: Partial<JournalRow>) => fromJournalRow(r))
      .filter((e): e is JournalEntry => !!e),
    gratitude: (gratitude.data ?? [])
      .map((r: Partial<GratitudeRow>) => fromGratitudeRow(r))
      .filter((e): e is GratitudeEntry => !!e),
  };
}

/** Push every local entry up (first sync uploads the device copy). */
export async function pushJournalEntries(
  userId: string,
  journal: readonly JournalEntry[],
  gratitude: readonly GratitudeEntry[],
  client: Client = supabase,
): Promise<void> {
  try {
    if (journal.length) {
      const { error } = await client.from('journal_entries').upsert(
        journal.map((e) => toJournalRow(userId, e)),
        { onConflict: 'user_id,entry_date' },
      );
      if (error) logger.warn('Journal sync failed', error.code ?? 'unknown');
    }
    // Never push a blank entry: it would wipe that day on the server.
    const nonEmptyGratitude = gratitude.filter((e) => e.items.some((i) => i.trim()));
    if (nonEmptyGratitude.length) {
      const { error } = await client.from('gratitude_entries').upsert(
        nonEmptyGratitude.map((e) => toGratitudeRow(userId, e)),
        { onConflict: 'user_id,entry_date' },
      );
      if (error) logger.warn('Gratitude sync failed', error.code ?? 'unknown');
    }
  } catch {
    logger.warn('Journal sync failed', 'network');
  }
}

/** One day changed: upsert it, or delete the row when cleared. */
export async function syncJournalDay(
  userId: string,
  date: string,
  text: string,
  client: Client = supabase,
): Promise<void> {
  try {
    if (!text.trim()) {
      await client.from('journal_entries').delete()
        .eq('user_id', userId).eq('entry_date', date);
      return;
    }
    const { error } = await client.from('journal_entries').upsert(
      [toJournalRow(userId, { date, text, updatedAt: new Date().toISOString() })],
      { onConflict: 'user_id,entry_date' },
    );
    if (error) logger.warn('Journal sync failed', error.code ?? 'unknown');
  } catch {
    logger.warn('Journal sync failed', 'network');
  }
}

export async function syncGratitudeDay(
  userId: string,
  entry: GratitudeEntry,
  client: Client = supabase,
): Promise<void> {
  // A blank save must never wipe today's existing server entry.
  if (!entry.items.some((i) => i.trim())) return;
  try {
    const { error } = await client.from('gratitude_entries').upsert(
      [toGratitudeRow(userId, entry)],
      { onConflict: 'user_id,entry_date' },
    );
    if (error) logger.warn('Gratitude sync failed', error.code ?? 'unknown');
  } catch {
    logger.warn('Gratitude sync failed', 'network');
  }
}

export { mergeGratitudeEntries };
