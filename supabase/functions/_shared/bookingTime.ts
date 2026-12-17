/**
 * Booking slots are wall-clock times in India. Validate them against the
 * current Asia/Kolkata date/time, never the server's UTC clock: early IST
 * mornings are still "yesterday" in UTC, and a same-day IST slot that has
 * already started must be rejected even though its date is today.
 */
export function kolkataDateTime(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  // Some ICU builds report midnight as hour "24" with h23; normalize it.
  const hour = value('hour') === '24' ? '00' : value('hour');
  return `${value('year')}-${value('month')}-${value('day')}T${hour}:${value('minute')}:${value('second')}`;
}

/** True when the requested slot start is at/before now in Asia/Kolkata. */
export function isPastKolkataSlot(date: string, time: string, now: Date = new Date()): boolean {
  const normalizedTime = time.length === 5 ? `${time}:00` : time;
  return `${date}T${normalizedTime}` <= kolkataDateTime(now);
}
