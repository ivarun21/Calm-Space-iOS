/** Pure slot helpers shared by student booking and expert schedule/clients. */

export interface BookableSlotLike {
  start_time?: unknown;
  end_time?: unknown;
  is_available?: unknown;
  is_booked?: unknown;
  booked_by?: unknown;
}

/** YYYY-MM-DD in the device's local timezone (never UTC-shifted). */
export function localDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Normalize "9:00 AM", "09:00" or "09:00:00" to "HH:MM:SS"; null if invalid. */
export function normalizeSessionTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/.exec(value.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? '0');
  const period = match[4]?.toUpperCase();
  if (minute > 59 || second > 59) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'PM' && hour !== 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

/** "9:00 AM" for display; never throws on legacy null/garbage times. */
export function formatSlotTime(value: unknown): string {
  const normalized = normalizeSessionTime(value);
  if (!normalized) return 'Time not set';
  const hour = Number(normalized.slice(0, 2));
  const minute = normalized.slice(3, 5);
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
  return `${displayHour}:${minute} ${period}`;
}

export function isBookedSlot(slot: BookableSlotLike): boolean {
  return slot.is_booked === true ||
    (slot.booked_by !== null && slot.booked_by !== undefined && slot.booked_by !== '');
}

/**
 * Slots a student may still book: available, not booked, and not in the
 * past. Past dates yield none; for today, start times at/before the local
 * current time are hidden.
 */
export function filterBookableSlots<T extends BookableSlotLike>(
  slots: readonly T[],
  date: string,
  now: Date = new Date(),
): T[] {
  const today = localDateString(now);
  if (date < today) return [];
  const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, '0')).join(':');
  return slots.filter((slot) => {
    // Legacy rows may have NULL is_available/is_booked; only an explicit
    // false hides a slot, otherwise old experts show no times at all.
    if (slot.is_available === false || isBookedSlot(slot)) return false;
    const start = normalizeSessionTime(slot.start_time);
    if (!start) return false;
    return date > today || start > nowTime;
  });
}

/** True when [start,end) overlaps any existing slot (exact dup included). */
export function overlapsExistingSlot(
  start: string,
  end: string,
  existing: readonly BookableSlotLike[],
): boolean {
  const normalizedStart = normalizeSessionTime(start);
  const normalizedEnd = normalizeSessionTime(end);
  if (!normalizedStart || !normalizedEnd) return true;
  return existing.some((slot) => {
    const slotStart = normalizeSessionTime(slot.start_time);
    const slotEnd = normalizeSessionTime(slot.end_time);
    return Boolean(slotStart && slotEnd &&
      normalizedStart < slotEnd && normalizedEnd > slotStart);
  });
}
