import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { localDateString, overlapsExistingSlot } from '@/lib/bookingSlots';

/** Default session times (50-minute slots, lunch hour skipped). */
export const DEFAULT_SLOT_TIMES = [
  { start_time: '08:00:00', end_time: '08:50:00' },
  { start_time: '09:00:00', end_time: '09:50:00' },
  { start_time: '10:00:00', end_time: '10:50:00' },
  { start_time: '11:00:00', end_time: '11:50:00' },
  { start_time: '12:00:00', end_time: '12:50:00' },
  { start_time: '14:00:00', end_time: '14:50:00' },
  { start_time: '15:00:00', end_time: '15:50:00' },
] as const;

export const AUTO_SLOT_DAYS = 30;

export interface PlannedSlot { date: string; start_time: string; end_time: string }

/**
 * Plan default slots for the next `days` days. Cleared dates (owner
 * deleted a slot that day; tombstone) are never refilled, so a deleted
 * slot never resurrects. On other dates only missing defaults are
 * added, and a default that overlaps any existing slot (not just an
 * exact start-time match) is skipped. Past times today are skipped.
 */
export function planAutoSlots(input: {
  now?: Date;
  days?: number;
  existingDates: ReadonlySet<string>;
  clearedDates?: ReadonlySet<string>;
  existingSlots?: readonly { date?: unknown; start_time?: unknown; end_time?: unknown }[];
}): PlannedSlot[] {
  const now = input.now ?? new Date();
  const days = input.days ?? AUTO_SLOT_DAYS;
  const cleared = input.clearedDates ?? new Set<string>();
  const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((p) => String(p).padStart(2, '0')).join(':');
  const planned: PlannedSlot[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dateString = localDateString(date);
    if (cleared.has(dateString)) continue;
    // A date with one legacy slot must still get its missing default
    // times; only cleared dates stay empty. Without slot detail, keep
    // the old whole-date skip so deleted slots never resurrect.
    if (!input.existingSlots && input.existingDates.has(dateString)) continue;
    const daySlots = (input.existingSlots ?? [])
      .filter((row) => row.date === dateString);
    const present = new Set(daySlots
      .map((row) => String(row.start_time ?? '').slice(0, 5)));
    for (const slot of DEFAULT_SLOT_TIMES) {
      // Exact start (covers legacy rows with no end_time) or any time
      // overlap with an existing/custom slot blocks the default.
      if (present.has(slot.start_time.slice(0, 5))) continue;
      if (overlapsExistingSlot(slot.start_time, slot.end_time, daySlots)) continue;
      if (offset === 0 && slot.start_time <= nowTime) continue;
      planned.push({ date: dateString, ...slot });
    }
  }
  return planned;
}

const clearedKey = (ownerId: string) => `auto_slots_cleared:${ownerId}`;

/** Remember a date the owner cleared, so auto-generation skips it. */
export async function markAutoSlotDateCleared(ownerId: string, date: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(clearedKey(ownerId));
    const dates: string[] = raw ? JSON.parse(raw) : [];
    // Server tombstone too, so a cleared date stays cleared on any
    // device. Fail-soft until the migration is applied.
    void supabase.from('auto_slot_cleared_dates')
      .upsert({ owner_id: ownerId, date }, { onConflict: 'owner_id,date', ignoreDuplicates: true })
      .then(() => undefined, () => undefined);
    if (!dates.includes(date)) {
      // Keep only recent tombstones; old dates are in the past anyway.
      await AsyncStorage.setItem(clearedKey(ownerId), JSON.stringify([...dates, date].slice(-120)));
    }
  } catch { /* best effort */ }
}

async function readClearedDates(ownerId: string): Promise<Set<string>> {
  const cleared = new Set<string>();
  try {
    const raw = await AsyncStorage.getItem(clearedKey(ownerId));
    const dates: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(dates)) {
      dates.forEach((d) => { if (typeof d === 'string') cleared.add(d); });
    }
  } catch { /* local tombstones are best effort */ }
  try {
    const { data } = await supabase
      .from('auto_slot_cleared_dates')
      .select('date')
      .eq('owner_id', ownerId);
    (data ?? []).forEach((row: { date: string }) => cleared.add(row.date));
  } catch { /* table arrives with its migration; local set still applies */ }
  return cleared;
}

const inFlight = new Set<string>();

/**
 * Make sure a peer/expert has default slots for the next 30 days.
 * Runs when the provider opens their home/schedule; safe to call often.
 * Only the owner can write their own rows (RLS), so this never creates
 * slots for someone else. The server trigger
 * (20261215_role_slot_sync.sql) already creates slots the moment a
 * role becomes PEER/EXPERT and deletes them on demotion; this client
 * pass only tops up the rolling 30-day window and skips every slot
 * and cleared date that already exists, so the two never clash.
 */
export async function ensureAutoSlots(profile: {
  id?: string | null;
  name?: string | null;
  registration_number?: string | number | null;
  type?: string | null;
} | null | undefined): Promise<number> {
  if (!profile?.id || !profile.registration_number) return 0;
  const isExpert = profile.type === 'EXPERT';
  if (!isExpert && profile.type !== 'PEER') return 0;
  const guardKey = `${profile.type}:${profile.id}`;
  if (inFlight.has(guardKey)) return 0;
  inFlight.add(guardKey);
  try {
    const table = isExpert ? 'expert_schedule' : 'student_schedule';
    const ownerField = isExpert ? 'expert_id' : 'peer_id';
    const today = new Date();
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + AUTO_SLOT_DAYS - 1);
    const { data: existing, error } = await supabase
      .from(table)
      .select('date, start_time, end_time')
      .eq(ownerField, profile.id)
      .gte('date', localDateString(today))
      .lte('date', localDateString(end));
    if (error) {
      logger.warn('Auto slots: could not read existing slots', error.code ?? error.message);
      return 0;
    }
    const planned = planAutoSlots({
      existingDates: new Set((existing ?? []).map((row: { date: string }) => row.date)),
      existingSlots: existing ?? [],
      clearedDates: await readClearedDates(profile.id),
    });
    if (planned.length === 0) return 0;
    const rows = planned.map((slot) => isExpert
      ? {
          expert_id: profile.id,
          expert_name: profile.name,
          expert_registration_number: profile.registration_number,
          ...slot,
          is_available: true,
          is_booked: false,
        }
      : {
          peer_id: profile.id,
          peer_name: profile.name,
          peer_registration_number: profile.registration_number,
          ...slot,
          is_available: true,
          is_booked: false,
        });
    // Chunked: one bad row must not lose a whole month of slots.
    let inserted = 0;
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      const { error: insertError } = await supabase.from(table).insert(chunk);
      if (insertError) {
        logger.warn('Auto slots: insert failed', insertError.code ?? insertError.message);
      } else {
        inserted += chunk.length;
      }
    }
    if (inserted === 0) return 0;
    logger.debug(`Auto slots: created ${inserted} ${profile.type} slots`);
    return inserted;
  } catch (error) {
    logger.warn('Auto slots failed', error instanceof Error ? error.message : 'unknown');
    return 0;
  } finally {
    inFlight.delete(guardKey);
  }
}
