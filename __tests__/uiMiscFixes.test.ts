import * as fs from 'fs';
import * as path from 'path';
import { MOOD_PROMPT_GRACE_MS, promptableMoodSlot } from '@/lib/moodSafety';

// UI misc batch: mandala surrounding UI, journal background/gratitude,
// smaller shared BackButton, home motivation line, one-tap mood popup
// with the one-hour skip, and scrollable select/picker popups.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('mandala surrounding UI (artwork untouched)', () => {
  const src = read('src/features/toolkit/screens/mandala-editor.tsx');

  it('keeps the exact palette, paths rendering and colouring logic', () => {
    for (const hex of ['#000000', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF',
      '#00FFFF', '#FFA500', '#800080', '#FFC0CB', '#A52A2A', '#808080', '#FF6B6B',
      '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD']) {
      expect(src).toContain(`"${hex}"`);
    }
    expect(src).toContain('viewBox="5 5 500 500"');
    expect(src).toContain('onPressIn={() => handlePress(p.id)}');
    expect(src).toContain('fill={pathColors[p.id] || p.defaultFill}');
    expect(src).toContain('strokeWidth={selectedTemplate.strokeWidth}');
  });

  it('has a themed header, cards, colour tray and responsive canvas', () => {
    expect(src).toContain('<BackButton />');
    expect(src).toContain('Mandala Colouring');
    expect(src).toContain('Colors.sunGlowSoft');
    expect(src).toContain('Colors.buttonPrimary');
    expect(src).toContain('useWindowDimensions');
    expect(src).toContain('windowWidth - 64');
    expect(src).not.toContain('width: 400');
    // No plain system buttons left.
    expect(src).not.toContain('<Button');
  });
});

describe('journal background + gratitude history', () => {
  const src = read('src/features/student/screens/JournalScreen.tsx');

  it('theme buttons share the row evenly inside a capped scroll popup', () => {
    expect(src).toContain("flexDirection: 'row', gap: 10");
    expect(src).toContain("maxHeight: '88%'");
    expect(src).toContain('💜 Deep Lavender');
    // Both theme buttons flex inside the box instead of overflowing it.
    expect(src.match(/flex: 1,\s*\n\s*minWidth: 0,\s*\n\s*minHeight: 52/g)?.length).toBe(2);
  });

  it('saved gratitude entries show on the journal screen and in the modal', () => {
    expect(src).toContain('💛 Saved Gratitude Entries');
    expect(src).toContain('Saved Entries');
    expect(src).not.toContain('gratitudeEntries.slice(0, 7)');
    // Saving no longer auto-closes the modal before history is seen.
    expect(src).not.toContain('setGratitudeModal(false);\n      }, 1200)');
  });

  it('toolkit gratitude shows the full history, newest first', () => {
    const toolkit = read('src/features/toolkit/screens/three-minute-gratitude.tsx');
    expect(toolkit).not.toContain('gratitudeEntries.slice(0, 5)');
    expect(toolkit).toContain('b.date.localeCompare(a.date)');
  });
});

describe('shared BackButton is smaller with a comfortable tap area', () => {
  const src = read('components/BackButton.tsx');
  it('small visual pill, large hitSlop', () => {
    expect(src).toContain('minHeight: 36');
    expect(src).toContain('paddingVertical: 5');
    expect(src).toContain('size={17}');
    expect(src).toContain('hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}');
  });
});

describe('home motivation line wraps instead of cutting', () => {
  const src = read('src/features/student/screens/StudentHomeScreen.tsx');
  it('is responsive and never single-line truncated', () => {
    expect(src).toContain('Take a slow breath. You are in a calm space.');
    expect(src).toContain('useWindowDimensions');
    expect(src).toContain('narrowPhone');
    expect(src).not.toMatch(/Take a slow breath[^<]*numberOfLines=\{1\}/);
    expect(src).toContain('numberOfLines={3}>Take a slow breath');
  });
});

describe('mood popup: one tap saves and closes; >1h missed is skipped', () => {
  const src = read('components/student/MoodCheckInModal.tsx');
  it('has no Done step; a successful tap closes the popup', () => {
    expect(src).not.toContain('>Done</Text>');
    expect(src).toContain('resetAndClose();');
    expect(src).toContain('Tap a mood — it saves and closes by itself.');
  });

  it('grace window is exactly one hour from the slot start', () => {
    expect(MOOD_PROMPT_GRACE_MS).toBe(60 * 60 * 1000);
    expect(promptableMoodSlot(new Date(2026, 11, 14, 13, 59), new Set())?.scheduleKey).toBe('slot_3');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 14, 1), new Set())).toBeNull();
    expect(promptableMoodSlot(new Date(2026, 11, 14, 20, 30), new Set())).toBeNull();
  });

  it('notification tap only opens the popup when a prompt is due', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      expect(read(rel)).toContain('if (await checkForMoodPrompt()) setMoodModalVisible(true);');
    }
  });
});

describe('select/picker popups scroll with capped height', () => {
  const cases: [string, string][] = [
    ['components/AppAlertHost.tsx', "maxHeight: '88%'"],
    ['components/PostMenuSheet.tsx', "maxHeight: '88%'"],
    ['components/student/MoodCalendar.tsx', "maxHeight: '88%'"],
    ['components/chat/ProfileBioSheet.tsx', "maxHeight: '88%'"],
    ['components/settings/DeleteAccountGate.tsx', "maxHeight: '90%'"],
    ['src/features/student/screens/ChatScreen.tsx', "maxHeight: '88%'"],
    ['src/features/toolkit/screens/toolkit-grounding.tsx', 'flexShrink: 1'],
    ['src/features/toolkit/screens/toolkit-movement.tsx', "maxHeight: '92%'"],
    ['src/features/toolkit/screens/toolkit-focus.tsx', "maxHeight: '92%'"],
  ];
  it.each(cases)('%s has ScrollView + capped height', (rel, needle) => {
    const src = read(rel);
    expect(src).toContain('ScrollView');
    expect(src).toContain(needle);
  });

  it('already-scrollable select popups stay scrollable', () => {
    for (const rel of [
      'components/admin/modals/UserTypeModal.tsx',
      'components/modals/ReportReasonHost.tsx',
      'src/components/ColorPicker.tsx',
      'components/student/ToolkitModal.tsx',
      'components/student/modals/BookingModal.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('ScrollView');
      // Capped by maxHeight, or a fixed sheet height (BookingModal 85%).
      expect(src).toMatch(/maxHeight|height: '\d+%'/);
    }
  });
});
