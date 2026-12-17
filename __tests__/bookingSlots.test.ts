import {
  filterBookableSlots,
  formatSlotTime,
  isBookedSlot,
  localDateString,
  normalizeSessionTime,
  overlapsExistingSlot,
} from '@/lib/bookingSlots';
import { isPastKolkataSlot, kolkataDateTime } from '../supabase/functions/_shared/bookingTime';

describe('booking slot helpers', () => {
  it('formats dates in local time, not UTC', () => {
    expect(localDateString(new Date(2026, 11, 14, 0, 30))).toBe('2026-12-14');
    expect(localDateString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('normalizes 12h and 24h session times', () => {
    expect(normalizeSessionTime('9:00 AM')).toBe('09:00:00');
    expect(normalizeSessionTime('12:00 PM')).toBe('12:00:00');
    expect(normalizeSessionTime('12:30 AM')).toBe('00:30:00');
    expect(normalizeSessionTime('14:00:00')).toBe('14:00:00');
    expect(normalizeSessionTime('25:00')).toBeNull();
    expect(normalizeSessionTime('')).toBeNull();
    expect(normalizeSessionTime(null)).toBeNull();
  });

  it('hides unavailable, booked and past-time slots', () => {
    const now = new Date(2026, 11, 14, 10, 30, 0);
    const slots = [
      { start_time: '09:00:00', is_available: true, is_booked: false },
      { start_time: '10:30:00', is_available: true, is_booked: false },
      { start_time: '11:00:00', is_available: true, is_booked: false },
      { start_time: '12:00:00', is_available: false, is_booked: false },
      { start_time: '14:00:00', is_available: true, is_booked: true },
      { start_time: '15:00:00', is_available: true, booked_by: 'student-uuid' },
    ];
    expect(filterBookableSlots(slots, '2026-12-14', now).map(s => s.start_time))
      .toEqual(['11:00:00']);
    expect(filterBookableSlots(slots, '2026-12-13', now)).toEqual([]);
    expect(filterBookableSlots(slots, '2026-12-15', now).map(s => s.start_time))
      .toEqual(['09:00:00', '10:30:00', '11:00:00']);
    // Legacy rows with NULL flags are still bookable.
    const legacy = [
      { start_time: '9:00:00', is_available: null, is_booked: null },
      { start_time: '10:00:00', is_available: null, is_booked: null, booked_by: null },
    ];
    expect(filterBookableSlots(legacy, '2026-12-15', now)).toHaveLength(2);
  });

  it('detects booked slots and overlaps (not only exact duplicates)', () => {
    expect(isBookedSlot({ is_booked: true })).toBe(true);
    expect(isBookedSlot({ booked_by: 'uuid' })).toBe(true);
    expect(isBookedSlot({ is_booked: false, booked_by: null })).toBe(false);
    const existing = [{ start_time: '09:30:00', end_time: '10:20:00' }];
    expect(overlapsExistingSlot('09:00:00', '09:50:00', existing)).toBe(true);
    expect(overlapsExistingSlot('10:00:00', '10:50:00', existing)).toBe(true);
    expect(overlapsExistingSlot('11:00:00', '11:50:00', existing)).toBe(false);
    expect(overlapsExistingSlot('08:00:00', '09:30:00', existing)).toBe(false);
  });
});

describe('Asia/Kolkata booking time validation', () => {
  it('converts UTC now to IST wall-clock', () => {
    // 2026-12-14T00:00:00Z is 05:30 IST the same day.
    expect(kolkataDateTime(new Date('2026-12-14T00:00:00Z')))
      .toBe('2026-12-14T05:30:00');
    // 2026-12-13T20:00:00Z is already 2026-12-14 01:30 IST.
    expect(kolkataDateTime(new Date('2026-12-13T20:00:00Z')))
      .toBe('2026-12-14T01:30:00');
  });

  it('rejects past IST slots even when the UTC date differs', () => {
    const now = new Date('2026-12-13T20:00:00Z'); // 14 Dec 01:30 IST
    expect(isPastKolkataSlot('2026-12-13', '23:00:00', now)).toBe(true);
    expect(isPastKolkataSlot('2026-12-14', '01:00:00', now)).toBe(true);
    expect(isPastKolkataSlot('2026-12-14', '09:00', now)).toBe(false);
    expect(isPastKolkataSlot('2026-12-15', '09:00:00', now)).toBe(false);
  });
});

describe('formatSlotTime (black-screen guard)', () => {
  it('formats valid times and never throws on legacy garbage', () => {
    expect(formatSlotTime('08:00:00')).toBe('8:00 AM');
    expect(formatSlotTime('14:00')).toBe('2:00 PM');
    expect(formatSlotTime(null)).toBe('Time not set');
    expect(formatSlotTime(undefined)).toBe('Time not set');
    expect(formatSlotTime(900)).toBe('Time not set');
    expect(formatSlotTime('garbage')).toBe('Time not set');
  });
});
