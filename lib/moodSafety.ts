// Pure mood safety helpers, independently testable without React Native.
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isCurrentMoodAccount(requestedUserId: string, authenticatedUserId: string | undefined): boolean {
  return requestedUserId.length > 0 && authenticatedUserId === requestedUserId;
}

export function createMoodSaveGate() {
  let busy = false;
  return {
    enter: () => {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave: () => { busy = false; },
  };
}

// Six daily check-in windows (local time). A prompt is only ever for the
// window the user is currently inside: once a window ends, its check-in
// expires instead of queueing up behind the current one.
export interface MoodTimeSlot {
  start: number; // inclusive local hour
  end: number; // exclusive local hour
  scheduleKey: string;
  label: string;
}

export const MOOD_TIME_SLOTS: readonly MoodTimeSlot[] = [
  { start: 8, end: 11, scheduleKey: 'slot_1', label: 'Morning (8-11 AM)' },
  { start: 11, end: 13, scheduleKey: 'slot_2', label: 'Late Morning (11 AM-1 PM)' },
  { start: 13, end: 15, scheduleKey: 'slot_3', label: 'Afternoon (1-3 PM)' },
  { start: 15, end: 17, scheduleKey: 'slot_4', label: 'Late Afternoon (3-5 PM)' },
  { start: 17, end: 19, scheduleKey: 'slot_5', label: 'Evening (5-7 PM)' },
  { start: 19, end: 21, scheduleKey: 'slot_6', label: 'Night (7-9 PM)' },
];

/** The slot containing `now`, or null outside check-in hours. */
export function currentMoodSlot(now: Date = new Date()): MoodTimeSlot | null {
  const hour = now.getHours();
  return MOOD_TIME_SLOTS.find((slot) => hour >= slot.start && hour < slot.end) ?? null;
}

/** How long after a slot starts its check-in may still be asked. */
export const MOOD_PROMPT_GRACE_MS = 60 * 60 * 1000;

/**
 * The slot to prompt for right now: only the current window, only if it
 * has no entry yet, and only within one hour of the slot starting. A
 * check-in missed by more than an hour is skipped for that slot — it is
 * never asked late, and expired earlier windows never prompt either.
 */
export function promptableMoodSlot(
  now: Date,
  completedScheduleKeys: ReadonlySet<string>,
): MoodTimeSlot | null {
  const slot = currentMoodSlot(now);
  if (!slot || completedScheduleKeys.has(slot.scheduleKey)) return null;
  const slotStart = new Date(now);
  slotStart.setHours(slot.start, 0, 0, 0);
  if (now.getTime() - slotStart.getTime() > MOOD_PROMPT_GRACE_MS) return null;
  return slot;
}

/** The slot an "HH:MM" / "HH:MM:SS" entry_time falls in, or null. */
export function moodSlotForEntryTime(entryTime: unknown): MoodTimeSlot | null {
  if (typeof entryTime !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(entryTime.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return MOOD_TIME_SLOTS.find((slot) => hour >= slot.start && hour < slot.end) ?? null;
}

/**
 * Schedule keys already handled by today's stored entries. Older saves
 * could land with an empty schedule_key even though they were made
 * inside a slot window; those still count for that window, otherwise
 * the app asks again and a second entry piles into the same slot.
 */
export function completedMoodScheduleKeys(
  entries: readonly { schedule_key?: string | null; entry_time?: string | null }[],
): Set<string> {
  const valid = new Set(MOOD_TIME_SLOTS.map((slot) => slot.scheduleKey));
  const done = new Set<string>();
  for (const entry of entries) {
    if (entry.schedule_key && valid.has(entry.schedule_key)) {
      done.add(entry.schedule_key);
    } else if (!entry.schedule_key) {
      const slot = moodSlotForEntryTime(entry.entry_time);
      if (slot) done.add(slot.scheduleKey);
    }
  }
  return done;
}

/**
 * Today's progress counts distinct completed slots (capped at the number
 * of slots), so duplicate/unscheduled entries cannot inflate it past 6/6
 * or count one window twice.
 */
export function countCompletedMoodSlots(
  entries: readonly { scheduleKey?: string | null }[],
): number {
  const valid = new Set(MOOD_TIME_SLOTS.map((slot) => slot.scheduleKey));
  const done = new Set<string>();
  for (const entry of entries) {
    if (entry.scheduleKey && valid.has(entry.scheduleKey)) {
      done.add(entry.scheduleKey);
    }
  }
  return done.size;
}

/**
 * Normalise a stored entry_date to a YYYY-MM-DD key. Depending on the
 * column type the value can come back as a plain date or as a full
 * timestamp ("2026-12-15T00:00:00+00:00"); without this the calendar
 * lookup by date key silently misses those entries.
 */
export function moodEntryDateKey(value: unknown): string {
  if (typeof value !== 'string') return '';
  const key = value.slice(0, 10);
  return isValidLocalDateKey(key) ? key : '';
}

/** A YYYY-MM-DD key that is a real calendar date (rejects 2026-02-31). */
export function isValidLocalDateKey(key: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/** Moods that should offer a gentle support follow-up after saving. */
export const SUPPORT_MOOD_LABELS = ['Sad', 'Angry', 'Anxious', 'Stressed'] as const;

export function moodNeedsSupport(label: string | null | undefined): boolean {
  return !!label && (SUPPORT_MOOD_LABELS as readonly string[]).includes(label);
}
