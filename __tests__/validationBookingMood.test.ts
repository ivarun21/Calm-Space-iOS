// Input-validation wiring for booking, mood, journal/gratitude,
// schedule time inputs and admin search. The screens delegate to
// lib/validation + INPUT_LIMITS; these tests pin the exact checks
// each screen performs (empty/whitespace, too long, wrong format,
// text in a number field, special/control characters) and that the
// screens actually call them.
import { readFileSync } from 'fs';
import { join } from 'path';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import {
  FIELD_LIMITS,
  validateEnum,
  validateText,
  validateTimeOfDay,
} from '@/lib/validation';
import { normalizeSessionTime } from '@/lib/bookingSlots';

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('booking reason/date/time/mode', () => {
  const reason = (input: unknown) =>
    validateText(input, { label: 'Reason', maxLength: 500, required: false });

  it('reason is optional: empty and whitespace-only pass as empty', () => {
    expect(reason('')).toEqual({ ok: true, value: '' });
    expect(reason('   \n\t ')).toEqual({ ok: true, value: '' });
  });

  it('reason is trimmed and capped at 500', () => {
    expect(reason('  exam stress  ')).toEqual({ ok: true, value: 'exam stress' });
    expect(reason('x'.repeat(500)).ok).toBe(true);
    const tooLong = reason('x'.repeat(501));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toMatch(/at most 500/);
  });

  it('reason rejects control characters but keeps normal punctuation', () => {
    expect(reason('hello\u0000world').ok).toBe(false);
    expect(reason('hello\u001B[31m').ok).toBe(false);
    expect(reason("It's about exams & sleep!").ok).toBe(true);
  });

  it('time must normalize and be a real time of day', () => {
    expect(normalizeSessionTime('09:00:00')).toBe('09:00:00');
    expect(normalizeSessionTime('9:00 AM')).toBe('09:00:00');
    expect(normalizeSessionTime('25:00')).toBeNull();
    expect(normalizeSessionTime('nine')).toBeNull();
    expect(normalizeSessionTime('')).toBeNull();
    expect(validateTimeOfDay('09', '00').ok).toBe(true);
    expect(validateTimeOfDay('24', '00').ok).toBe(false);
    expect(validateTimeOfDay('09', '60').ok).toBe(false);
  });

  it('session mode is an enum', () => {
    expect(validateEnum('online', ['online', 'offline'] as const, 'Session mode').ok).toBe(true);
    expect(validateEnum('phone', ['online', 'offline'] as const, 'Session mode').ok).toBe(false);
    expect(validateEnum('', ['online', 'offline'] as const, 'Session mode').ok).toBe(false);
    expect(validateEnum(null, ['online', 'offline'] as const, 'Session mode').ok).toBe(false);
  });

  it('BookingModal wires the checks and clears a stale reason on close', () => {
    const src = read('components/student/modals/BookingModal.tsx');
    expect(src).toContain('validateText(reason');
    expect(src).toContain('validateTimeOfDay(timeHour, timeMinute)');
    expect(src).toContain("setReason('')");
    expect(src).toContain('maxLength={500}');
    expect(src).toContain('already passed');
  });
});

describe('mood note', () => {
  it('note cap is FIELD_LIMITS.moodNote (280)', () => {
    expect(FIELD_LIMITS.moodNote).toBe(280);
    const note = (input: unknown) =>
      validateText(input, { label: 'Note', maxLength: FIELD_LIMITS.moodNote, required: false });
    expect(note('  ').ok).toBe(true);
    expect(note('x'.repeat(280)).ok).toBe(true);
    expect(note('x'.repeat(281)).ok).toBe(false);
    expect(note('bad\u0007note').ok).toBe(false);
  });

  it('MoodCheckInModal caps, strips control chars and trims before saving', () => {
    const src = read('components/student/MoodCheckInModal.tsx');
    expect(src).toContain('maxLength={FIELD_LIMITS.moodNote}');
    expect(src).toContain('stripControlChars(text)');
    expect(src).toContain('onSelectMood(mood.emoji, note.trim())');
  });
});

describe('journal and gratitude', () => {
  it('limits match INPUT_LIMITS', () => {
    expect(INPUT_LIMITS.journalEntry).toBe(10000);
    expect(INPUT_LIMITS.gratitudeItem).toBe(200);
    expect(INPUT_LIMITS.search).toBe(100);
    const item = (input: unknown) =>
      validateText(input, { label: 'Gratitude item', maxLength: INPUT_LIMITS.gratitudeItem, required: false });
    expect(item('').ok).toBe(true);
    expect(item('   ').ok).toBe(true);
    expect(item('x'.repeat(201)).ok).toBe(false);
    expect(item('family\u0000').ok).toBe(false);
  });

  it('JournalScreen caps/strips journal, gratitude and search input', () => {
    const src = read('src/features/student/screens/JournalScreen.tsx');
    expect(src).toContain('stripControlChars(rawText).slice(0, INPUT_LIMITS.journalEntry)');
    expect(src).toContain('maxLength={INPUT_LIMITS.journalEntry}');
    expect(src).toContain('maxLength={INPUT_LIMITS.gratitudeItem}');
    expect(src).toContain('maxLength={INPUT_LIMITS.search}');
    expect(src).toContain("validateText(item, { label: 'Gratitude item'");
  });

  it('toolkit gratitude/focus/grounding cap and strip their inputs', () => {
    const gratitude = read('src/features/toolkit/screens/three-minute-gratitude.tsx');
    expect(gratitude).toContain('maxLength={INPUT_LIMITS.gratitudeItem}');
    expect(gratitude).toContain('stripControlChars(text)');
    expect(gratitude).toContain("validateText(item, { label: 'Gratitude item'");

    const focus = read('src/features/toolkit/screens/toolkit-focus.tsx');
    expect(focus).toContain('maxLength={INPUT_LIMITS.toolkitWord}');
    expect(focus).toContain('maxLength={INPUT_LIMITS.toolkitLongText}');
    expect(focus).toContain('validateText(scannerInput');

    const grounding = read('src/features/toolkit/screens/toolkit-grounding.tsx');
    expect(grounding).toContain('maxLength={INPUT_LIMITS.toolkitShortText}');
    expect(grounding).toContain('stripControlChars(value)');
    expect(grounding).toContain('stripControlChars(text)');
  });
});

describe('schedule hour/minute inputs', () => {
  it('accepts real times, including 0 and single digits', () => {
    expect(validateTimeOfDay('0', '0')).toEqual({ ok: true, hour: 0, minute: 0 });
    expect(validateTimeOfDay('9', '5')).toEqual({ ok: true, hour: 9, minute: 5 });
    expect(validateTimeOfDay('23', '59')).toEqual({ ok: true, hour: 23, minute: 59 });
  });

  it('rejects empty, whitespace, text, decimals and out-of-range values', () => {
    for (const bad of ['', '  ', 'abc', '9a', '9.5', '-1', '24', '99']) {
      expect(validateTimeOfDay(bad, '00').ok).toBe(false);
    }
    for (const bad of ['', '  ', 'ab', '5x', '5.5', '-5', '60', '99']) {
      expect(validateTimeOfDay('09', bad).ok).toBe(false);
    }
    expect(validateTimeOfDay(null, '00').ok).toBe(false);
    expect(validateTimeOfDay(undefined, undefined).ok).toBe(false);
  });

  it('both schedule screens validate before inserting and cap at 2 chars', () => {
    for (const rel of [
      'src/features/expert/screens/ExpertScheduleScreen.tsx',
      'src/features/student/screens/PeerScheduleScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('validateTimeOfDay(');
      expect(src).toContain('maxLength={2}');
      expect(src).toContain("keyboardType=\"numeric\"");
      // Letters typed into a number field are stripped, never stored.
      expect(src).toContain("text.replace(/[^0-9]/g, '')");
    }
    // Past-time rejection: expert screen inline, peer via validateCustomSlot.
    expect(read('src/features/expert/screens/ExpertScheduleScreen.tsx'))
      .toContain('already passed');
    expect(read('src/features/student/screens/PeerScheduleScreen.tsx'))
      .toContain('validateCustomSlot({');
  });
});

describe('admin search and activity logs', () => {
  it('search inputs are capped and strip control characters', () => {
    for (const rel of [
      'components/admin/ActivityLogs.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('maxLength={INPUT_LIMITS.search}');
      expect(src).toContain('stripSearchControlChars(text)');
    }
    const logs = read('components/admin/ActivityLogs.tsx');
    expect(logs).toContain('No activity matches your search.');
  });

  it('SOS/emergency screens have no text input to validate', () => {
    for (const rel of [
      'src/features/student/screens/StudentEmergencyScreen.tsx',
      'src/features/expert/screens/ExpertEmergencyScreen.tsx',
    ]) {
      expect(read(rel)).not.toContain('<TextInput');
    }
  });
});
