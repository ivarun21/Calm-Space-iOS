jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

import { planAutoSlots, DEFAULT_SLOT_TIMES } from '@/lib/autoSchedule';

describe('auto slot planning (next 30 days)', () => {
  const now = new Date(2026, 11, 15, 7, 0, 0); // 15 Dec 2026, 7 AM local

  it('fills 30 empty days with every default time, from 8 AM', () => {
    const planned = planAutoSlots({ now, existingDates: new Set() });
    expect(planned).toHaveLength(30 * DEFAULT_SLOT_TIMES.length);
    expect(planned[0]).toEqual({ date: '2026-12-15', start_time: '08:00:00', end_time: '08:50:00' });
    expect(planned[planned.length - 1].date).toBe('2027-01-13');
  });

  it('skips past times today', () => {
    const planned = planAutoSlots({ now: new Date(2026, 11, 15, 11, 30), existingDates: new Set() });
    const today = planned.filter((s) => s.date === '2026-12-15');
    expect(today.map((s) => s.start_time)).toEqual(['12:00:00', '14:00:00', '15:00:00']);
  });

  it('never refills a date that already has slots (deleted slots stay deleted)', () => {
    const planned = planAutoSlots({
      now,
      existingDates: new Set(['2026-12-15', '2026-12-16']),
    });
    expect(planned.some((s) => s.date === '2026-12-15')).toBe(false);
    expect(planned.some((s) => s.date === '2026-12-16')).toBe(false);
    expect(planned).toHaveLength(28 * DEFAULT_SLOT_TIMES.length);
  });

  it('never refills a date the owner cleared', () => {
    const planned = planAutoSlots({
      now,
      existingDates: new Set(),
      clearedDates: new Set(['2026-12-20']),
    });
    expect(planned.some((s) => s.date === '2026-12-20')).toBe(false);
  });
});

describe('auto slots fill missing times on a partly-filled date', () => {
  const now = new Date(2026, 11, 15, 7, 0, 0);
  it('adds only the default times that are not already there', () => {
    const planned = planAutoSlots({
      now,
      days: 1,
      existingDates: new Set(['2026-12-15']),
      existingSlots: [{ date: '2026-12-15', start_time: '09:00:00' }],
    });
    expect(planned.map((s) => s.start_time)).toEqual([
      '08:00:00', '10:00:00', '11:00:00', '12:00:00', '14:00:00', '15:00:00',
    ]);
  });
  it('still never fills a cleared date', () => {
    const planned = planAutoSlots({
      now,
      days: 1,
      existingDates: new Set(),
      clearedDates: new Set(['2026-12-15']),
      existingSlots: [],
    });
    expect(planned).toEqual([]);
  });
});

describe('auto slots respect time overlap, not only exact start', () => {
  const now = new Date(2026, 11, 15, 7, 0, 0);
  it('a custom slot blocks every default it overlaps', () => {
    const planned = planAutoSlots({
      now,
      days: 1,
      existingDates: new Set(['2026-12-15']),
      existingSlots: [{ date: '2026-12-15', start_time: '09:30:00', end_time: '10:20:00' }],
    });
    // 09:00-09:50 and 10:00-10:50 both overlap 09:30-10:20.
    expect(planned.map((s) => s.start_time)).toEqual([
      '08:00:00', '11:00:00', '12:00:00', '14:00:00', '15:00:00',
    ]);
  });
  it('a slot that only touches a default boundary does not block it', () => {
    const planned = planAutoSlots({
      now,
      days: 1,
      existingDates: new Set(['2026-12-15']),
      existingSlots: [{ date: '2026-12-15', start_time: '08:50:00', end_time: '09:00:00' }],
    });
    expect(planned.map((s) => s.start_time)).toContain('08:00:00');
    expect(planned.map((s) => s.start_time)).toContain('09:00:00');
  });
  it('legacy row without end_time still blocks its exact start', () => {
    const planned = planAutoSlots({
      now,
      days: 1,
      existingDates: new Set(['2026-12-15']),
      existingSlots: [{ date: '2026-12-15', start_time: '09:00:00' }],
    });
    expect(planned.map((s) => s.start_time)).not.toContain('09:00:00');
  });
});

describe('expert single-slot delete tombstones the date', () => {
  it('ExpertScheduleScreen does not only tombstone the last slot', () => {
    const { readFileSync } = require('fs');
    const { join } = require('path');
    const screen = readFileSync(
      join(__dirname, '..', 'src', 'features', 'expert', 'screens', 'ExpertScheduleScreen.tsx'),
      'utf8',
    );
    expect(screen).toContain('markAutoSlotDateCleared(profile.id, slot.date)');
    expect(screen).not.toContain('slots.length <= 1');
  });
});
