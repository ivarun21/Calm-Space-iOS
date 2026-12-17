import {
  autoGenerateMarkerKey,
  isBookedSlot,
  normalizeSessionTimeToDb,
  shouldAutoGenerateMonth,
  slotsOverlap,
  validateCustomSlot,
} from '@/lib/peerScheduleSafety';

describe('normalizeSessionTimeToDb', () => {
  it('normalizes every stored session_time shape', () => {
    expect(normalizeSessionTimeToDb('09:00:00')).toBe('09:00:00');
    expect(normalizeSessionTimeToDb('9:00')).toBe('09:00:00');
    expect(normalizeSessionTimeToDb('09:00 AM')).toBe('09:00:00');
    expect(normalizeSessionTimeToDb('2:00 PM')).toBe('14:00:00');
    expect(normalizeSessionTimeToDb('12:00 AM')).toBe('00:00:00');
    expect(normalizeSessionTimeToDb('12:00 PM')).toBe('12:00:00');
  });

  it('rejects invalid times instead of producing 09:00:00:00', () => {
    expect(normalizeSessionTimeToDb('25:00')).toBeNull();
    expect(normalizeSessionTimeToDb('09:99')).toBeNull();
    expect(normalizeSessionTimeToDb('')).toBeNull();
    expect(normalizeSessionTimeToDb(undefined)).toBeNull();
  });
});

describe('validateCustomSlot', () => {
  const now = new Date(2026, 11, 14, 10, 0); // 14 Dec 2026, 10:00 local
  const existing = [{ start_time: '11:00:00', end_time: '11:50:00' }];

  it('accepts a future non-overlapping slot', () => {
    expect(validateCustomSlot({
      date: '2026-12-14', start_time: '12:00:00', end_time: '12:50:00',
      existingSlots: existing, now,
    })).toBeNull();
    // Touching edges do not overlap.
    expect(validateCustomSlot({
      date: '2026-12-14', start_time: '11:50:00', end_time: '12:30:00',
      existingSlots: existing, now,
    })).toBeNull();
  });

  it('rejects overlapping slots', () => {
    expect(validateCustomSlot({
      date: '2026-12-14', start_time: '11:30:00', end_time: '12:10:00',
      existingSlots: existing, now,
    })).toMatch(/overlaps/);
    expect(slotsOverlap(
      { start_time: '10:00:00', end_time: '12:00:00' },
      { start_time: '11:00:00', end_time: '11:50:00' },
    )).toBe(true);
  });

  it('rejects past slots and inverted ranges', () => {
    expect(validateCustomSlot({
      date: '2026-12-14', start_time: '09:00:00', end_time: '09:50:00',
      existingSlots: [], now,
    })).toMatch(/already passed/);
    expect(validateCustomSlot({
      date: '2026-12-13', start_time: '15:00:00', end_time: '15:50:00',
      existingSlots: [], now,
    })).toMatch(/already passed/);
    expect(validateCustomSlot({
      date: '2026-12-15', start_time: '12:00:00', end_time: '11:00:00',
      existingSlots: [], now,
    })).toMatch(/after start/);
  });
});

describe('auto-generate resurrection guard', () => {
  it('generates only the first time a month is seen empty', () => {
    expect(shouldAutoGenerateMonth({ hasMarker: false, existingSlotCount: 0 })).toBe(true);
    expect(shouldAutoGenerateMonth({ hasMarker: true, existingSlotCount: 0 })).toBe(false);
    expect(shouldAutoGenerateMonth({ hasMarker: false, existingSlotCount: 3 })).toBe(false);
  });

  it('marker keys are per peer and month', () => {
    expect(autoGenerateMarkerKey(123, 2026, 11)).toBe('peer_schedule_autogen:123:2026-12');
    expect(autoGenerateMarkerKey(123, 2027, 0)).not.toBe(autoGenerateMarkerKey(123, 2026, 11));
  });

  it('booked slots are recognized for delete blocking', () => {
    expect(isBookedSlot({ is_available: false })).toBe(true);
    expect(isBookedSlot({ is_available: true })).toBe(false);
    expect(isBookedSlot({})).toBe(false);
  });
});
