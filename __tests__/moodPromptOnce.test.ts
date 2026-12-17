/**
 * Mood asked-once tests.
 * Supabase and AsyncStorage are mocked: no live data is touched.
 */
const mockStore = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { from: jest.fn() },
  SUPABASE_URL: 'https://example.supabase.co',
}));

import * as fs from 'fs';
import * as path from 'path';

import {
  completedMoodScheduleKeys,
  moodSlotForEntryTime,
  promptableMoodSlot,
} from '@/lib/moodSafety';
import {
  moodPromptMarkerStorageKey,
  parseMoodPromptMarkers,
} from '@/lib/moodPromptState';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('mood asked once per slot', () => {
  it('maps entry times to their slot', () => {
    expect(moodSlotForEntryTime('08:16:00')?.scheduleKey).toBe('slot_1');
    expect(moodSlotForEntryTime('12:59')?.scheduleKey).toBe('slot_2');
    expect(moodSlotForEntryTime('07:59')).toBeNull();
    expect(moodSlotForEntryTime('21:00')).toBeNull();
    expect(moodSlotForEntryTime('bad')).toBeNull();
    expect(moodSlotForEntryTime(null)).toBeNull();
  });

  it('counts legacy unscheduled entries inside a slot as that slot done', () => {
    const done = completedMoodScheduleKeys([
      { schedule_key: '', entry_time: '08:16:00' },
      { schedule_key: null, entry_time: '18:05:00' },
      { schedule_key: 'slot_3', entry_time: '13:10:00' },
      { schedule_key: '', entry_time: '23:30:00' },
    ]);
    expect([...done].sort()).toEqual(['slot_1', 'slot_3', 'slot_5']);
    // 08:16 slot_1 done means no re-ask inside the grace hour.
    expect(promptableMoodSlot(new Date(2026, 11, 17, 8, 30), done)).toBeNull();
  });

  it('parses handled markers defensively and keys them per account', () => {
    expect(parseMoodPromptMarkers(null)).toEqual({});
    expect(parseMoodPromptMarkers('not json')).toEqual({});
    expect(parseMoodPromptMarkers(JSON.stringify({
      '2026-12-17': ['slot_1', 'slot_1', 'slot_99', 7],
      'bad-date': ['slot_2'],
      '2026-12-16': 'slot_3',
    }))).toEqual({ '2026-12-17': ['slot_1'] });
    expect(moodPromptMarkerStorageKey('user-a')).not.toBe(
      moodPromptMarkerStorageKey('user-b'),
    );
  });

  it('save updates the same slot row instead of inserting a duplicate', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain('updateExistingSlotEntry');
    expect(hook).toContain("code === '23505'");
    expect(hook).toContain("recordMoodSlotHandled(userId, entryDate, finalScheduleKey, 'done')");
  });

  it('delete and skip mark the slot handled so it is never re-asked', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain("recordMoodSlotHandled(userId, entryDate, scheduleKey, 'deleted')");
    expect(hook).toContain("recordMoodSlotHandled(userId, getTodayKey(), scheduleKey, 'skipped')");
    expect(hook).toContain('handledMoodScheduleKeys(userId, today)');
    const modal = read('components/student/MoodCheckInModal.tsx');
    expect(modal).toContain('onSkip');
    expect(modal).toContain('skipAndClose');
    for (const screen of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      expect(read(screen)).toContain('dismissMoodPrompt');
    }
  });

  it('migration enforces one entry per slot and server handled marks', () => {
    const sql = read('supabase/migrations/20261217_mood_slot_once.sql');
    expect(sql).toContain('mood_entries_one_per_slot');
    expect(sql).toContain('create unique index');
    expect(sql).toContain('mood_prompt_state');
    expect(sql).toContain('enable row level security');
  });
});
