import {
  countCompletedMoodSlots,
  createMoodSaveGate,
  currentMoodSlot,
  getLocalDateKey,
  isCurrentMoodAccount,
  isValidLocalDateKey,
  promptableMoodSlot,
} from '@/lib/moodSafety';

describe('mood safety helpers', () => {
  it('uses the device-local calendar date for mood entries', () => {
    expect(getLocalDateKey(new Date(2026, 11, 13, 0, 5))).toBe('2026-12-13');
    expect(getLocalDateKey(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31');
  });

  it('rejects a save for a different or missing authenticated account', () => {
    expect(isCurrentMoodAccount('student-a', 'student-a')).toBe(true);
    expect(isCurrentMoodAccount('student-a', 'student-b')).toBe(false);
    expect(isCurrentMoodAccount('student-a', undefined)).toBe(false);
  });

  it('rejects concurrent saves until the first attempt finishes', () => {
    const gate = createMoodSaveGate();
    expect(gate.enter()).toBe(true);
    expect(gate.enter()).toBe(false);
    gate.leave();
    expect(gate.enter()).toBe(true);
  });

  it('only prompts for the current slot; expired slots never queue', () => {
    // 10:30 is inside slot_1 (8-11) but over an hour after it started:
    // that check-in is skipped and never asked late.
    expect(currentMoodSlot(new Date(2026, 11, 14, 10, 30))?.scheduleKey).toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 10, 30), new Set())).toBeNull();
    // Within the first hour of a slot it still prompts.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 8, 30), new Set())?.scheduleKey)
      .toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 9, 0), new Set())?.scheduleKey)
      .toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 9, 1), new Set())).toBeNull();
    // 12:00 is exactly one hour into slot_2 (11-13): still promptable,
    // and slot_1 must not prompt even if missed.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 12, 0), new Set())?.scheduleKey)
      .toBe('slot_2');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 12, 1), new Set())).toBeNull();
    // Current slot already done: no prompt.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 12, 0), new Set(['slot_2'])))
      .toBeNull();
    // Outside check-in hours: no prompt.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 7, 59), new Set())).toBeNull();
    expect(promptableMoodSlot(new Date(2026, 11, 14, 21, 0), new Set())).toBeNull();
    // Window boundaries are start-inclusive, end-exclusive.
    expect(currentMoodSlot(new Date(2026, 11, 14, 11, 0))?.scheduleKey).toBe('slot_2');
    expect(currentMoodSlot(new Date(2026, 11, 14, 20, 59))?.scheduleKey).toBe('slot_6');
  });

  it('counts progress by unique completed slots', () => {
    expect(countCompletedMoodSlots([
      { scheduleKey: 'slot_1' },
      { scheduleKey: 'slot_1' },
      { scheduleKey: 'slot_2' },
      { scheduleKey: '' },
      { scheduleKey: null },
      {},
      { scheduleKey: 'slot_99' },
    ])).toBe(2);
    expect(countCompletedMoodSlots([])).toBe(0);
  });

  it('validates local date keys as real calendar dates', () => {
    expect(isValidLocalDateKey('2026-12-14')).toBe(true);
    expect(isValidLocalDateKey('2024-02-29')).toBe(true);
    expect(isValidLocalDateKey('2026-02-29')).toBe(false);
    expect(isValidLocalDateKey('2026-13-01')).toBe(false);
    expect(isValidLocalDateKey('14-12-2026')).toBe(false);
    expect(isValidLocalDateKey('')).toBe(false);
  });
});
