import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '@/lib/supabase';
import { getLocalDateKey, MOOD_TIME_SLOTS } from '@/lib/moodSafety';

// A mood slot is asked exactly once. Saving, skipping or deleting the
// entry all mark the slot handled, and that mark must survive logout,
// login and app restarts — otherwise the same slot is asked again and
// duplicate entries pile up. The mark lives on the server
// (mood_prompt_state, see the 20261217 migration) with a device copy as
// fallback until that table is live; either source is enough to stay
// silent, and a failed read/write never blocks the app.

export type MoodSlotHandledStatus = 'done' | 'skipped' | 'deleted';

const VALID_KEYS = new Set(MOOD_TIME_SLOTS.map((slot) => slot.scheduleKey));
const KEEP_DAYS = 14;

export function moodPromptMarkerStorageKey(userId: string): string {
  return `mood_prompt_handled:${userId}`;
}

/** Parse the stored { dateKey: [scheduleKey] } marker map defensively. */
export function parseMoodPromptMarkers(raw: string | null): Record<string, string[]> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [date, keys] of Object.entries(parsed)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(keys)) continue;
      const clean = keys.filter(
        (key): key is string => typeof key === 'string' && VALID_KEYS.has(key),
      );
      if (clean.length) out[date] = [...new Set(clean)];
    }
    return out;
  } catch {
    return {};
  }
}

function pruneMarkers(markers: Record<string, string[]>): Record<string, string[]> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - KEEP_DAYS);
  const cutoffKey = getLocalDateKey(cutoff);
  const out: Record<string, string[]> = {};
  for (const [date, keys] of Object.entries(markers)) {
    if (date >= cutoffKey) out[date] = keys;
  }
  return out;
}

export async function readLocalMoodMarkers(
  userId: string,
  entryDate: string,
): Promise<Set<string>> {
  try {
    const markers = parseMoodPromptMarkers(
      await AsyncStorage.getItem(moodPromptMarkerStorageKey(userId)),
    );
    return new Set(markers[entryDate] ?? []);
  } catch {
    return new Set();
  }
}

async function writeLocalMoodMarker(
  userId: string,
  entryDate: string,
  scheduleKey: string,
): Promise<void> {
  try {
    const key = moodPromptMarkerStorageKey(userId);
    const markers = pruneMarkers(parseMoodPromptMarkers(await AsyncStorage.getItem(key)));
    markers[entryDate] = [...new Set([...(markers[entryDate] ?? []), scheduleKey])];
    await AsyncStorage.setItem(key, JSON.stringify(markers));
  } catch {
    // Device copy is a fallback only; the server mark is the real one.
  }
}

/** Server marks for one day; empty while the table is not live yet. */
export async function fetchServerMoodMarkers(
  userId: string,
  entryDate: string,
): Promise<Set<string>> {
  try {
    const { data, error } = await supabase
      .from('mood_prompt_state')
      .select('schedule_key')
      .eq('user_id', userId)
      .eq('entry_date', entryDate);
    if (error || !data) return new Set();
    return new Set(
      data
        .map((row: any) => row.schedule_key)
        .filter((key: unknown): key is string =>
          typeof key === 'string' && VALID_KEYS.has(key)),
    );
  } catch {
    return new Set();
  }
}

/** Every slot already handled on a day, from server and device marks. */
export async function handledMoodScheduleKeys(
  userId: string,
  entryDate: string,
): Promise<Set<string>> {
  const [local, server] = await Promise.all([
    readLocalMoodMarkers(userId, entryDate),
    fetchServerMoodMarkers(userId, entryDate),
  ]);
  return new Set([...local, ...server]);
}

/**
 * Mark one slot handled (saved / skipped / deleted) on the device and
 * the server. Best-effort both ways: if the server table is not live
 * yet the device mark still stops a repeat prompt on this phone, and
 * once the migration runs the server mark covers logout/login and
 * other devices too.
 */
export async function recordMoodSlotHandled(
  userId: string,
  entryDate: string,
  scheduleKey: string,
  status: MoodSlotHandledStatus,
): Promise<void> {
  if (!userId || !VALID_KEYS.has(scheduleKey)) return;
  await writeLocalMoodMarker(userId, entryDate, scheduleKey);
  try {
    await supabase.from('mood_prompt_state').upsert(
      {
        user_id: userId,
        entry_date: entryDate,
        schedule_key: scheduleKey,
        status,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,entry_date,schedule_key' },
    );
  } catch {
    // Table not live yet — device mark above already applied.
  }
}
