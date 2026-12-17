import * as fs from 'fs';
import * as path from 'path';
import { composerBottomPadding } from '@/lib/useComposerPadding';

// Varun's list (16 Dec 2026): tab bar blur with content scrolling
// behind it, chat composer touching the bottom properly, and the
// app running on old phones / Android 10.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('glass tab bar blur overlay', () => {
  const bar = read('components/GlassTabBar.tsx');

  it('floats over content instead of sitting in its own section', () => {
    expect(bar).toContain("position: 'absolute'");
    expect(bar).toContain('bottom: 0');
  });

  it('blurs what scrolls behind it, with a safe fallback on old Android', () => {
    expect(bar).toContain('BlurView');
    expect(bar).toContain('blurMethod="dimezisBlurViewSdk31Plus"');
    expect(bar).toContain('blurTarget={blurTarget}');
  });


  it('stays bright white-lavender glass, never grey or dark', () => {
    expect(bar).toContain("tint=\"light\"");
    expect(bar).toContain('rgba(255,255,255,0.94)');
    expect(bar).toContain('rgba(226,213,240,0.88)');
    expect(bar).not.toContain('rgba(255,255,255,0.62)');
  });

  it('hides while the keyboard is open so it never covers an input', () => {
    expect(bar).toContain('keyboardVisible');
    expect(bar).toContain('if (keyboardVisible) return null;');
  });

  it('every home screen wraps content in a blur target and leaves scroll room', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      const text = read(rel);
      expect(text).toContain('BlurTargetView');
      expect(text).toContain('blurTarget={blurTargetRef}');
      expect(text).toContain('GLASS_TAB_BAR_SPACE');
    }
  });
});

describe('chat composer touches the bottom', () => {
  it('padding follows the bottom inset, and shrinks with the keyboard open', () => {
    // 16 Dec baad wala fix: composer thoda upar (14) taaki har phone
    // par poora dikhe; keyboard khula ho to safe-area ka hissa (cap
    // 20) bhi rehta hai, poora 3-button-nav inset nahi.
    expect(composerBottomPadding(0, false)).toBe(14);
    expect(composerBottomPadding(24, false)).toBe(24);
    expect(composerBottomPadding(24, true)).toBe(20);
    expect(composerBottomPadding(16, true)).toBe(16);
    expect(composerBottomPadding(0, true)).toBe(14);
  });

  it('student/admin and expert composers use it, with no strip under the input', () => {
    const student = read('src/features/student/screens/ChatScreen.tsx');
    const expert = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(student).toContain('paddingBottom: composerPaddingBottom');
    expect(expert).toContain('paddingBottom: composerPaddingBottom');
    // Android resize mode already shrinks the window; KAV 'height'
    // double-counts and floats the composer off the bottom.
    expect(student).not.toContain("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}");
    expect(expert).not.toContain("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}");
    // The expert message-count footer used to sit under the composer.
    expect(expert).not.toContain('styles.footer');
  });
});

describe('old phone / Android 10 support', () => {
  it('minSdk is pinned at 24, well below Android 10 (API 29)', () => {
    const appJson = JSON.parse(read('app.json'));
    const buildProps = appJson.expo.plugins.find(
      (plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties',
    );
    expect(buildProps[1].android.minSdkVersion).toBe(24);
    expect(buildProps[1].android.minSdkVersion).toBeLessThanOrEqual(29);
  });

  it('expo-blur is installed for the tab bar blur', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies['expo-blur']).toBeTruthy();
  });
});
