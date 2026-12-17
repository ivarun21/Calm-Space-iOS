import * as fs from 'fs';
import * as path from 'path';
import {
  composerBottomPadding,
  scrollPaddingAboveKeyboard,
} from '@/lib/useComposerPadding';

// Varun ki list (16 Dec 2026) points 1, 2, 7, 12: toolkit ke sab
// section, register password aur chat composer keyboard ke peeche
// chhup jaate the (edge-to-edge Android par window resize nahi hoti,
// sirf KeyboardAvoidingView kaafi nahi), aur authenticator code box
// mein cursor nahi aata tha. Chat wala manual keyboard inset hi
// har jagah lagaya gaya hai.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const TOOLKIT_INPUT_SCREENS = [
  'src/features/toolkit/screens/three-minute-gratitude.tsx',
  'src/features/toolkit/screens/toolkit-grounding.tsx',
  'src/features/toolkit/screens/toolkit-focus.tsx',
];

describe('point 1: toolkit inputs keyboard ke upar', () => {
  it.each(TOOLKIT_INPUT_SCREENS)(
    '%s manual keyboard inset + focus-scroll use karta hai, Android height behavior nahi',
    (rel) => {
      const source = read(rel);
      expect(source).toContain('useKeyboardSafeScroll');
      expect(source).toContain('keyboardInset');
      expect(source).toContain('scrollFocusedIntoView');
      // 'height' edge-to-edge par kaam nahi karta / double-count karta hai
      expect(source).not.toContain("Platform.OS === 'ios' ? 'padding' : 'height'");
      expect(source).toContain("Platform.OS === 'ios' ? 'padding' : undefined");
    },
  );

  it('grounding ke dono modals aur focus ke dono modals inset lagate hain', () => {
    const grounding = read(TOOLKIT_INPUT_SCREENS[1]);
    expect(grounding).toContain('paddingBottom: grounding54321Scroll.keyboardInset');
    expect(grounding).toContain('paddingBottom: describeWorldScroll.keyboardInset');
    // Describe Your World ke 6 inputs par focus-scroll
    expect(grounding.split('describeWorldScroll.scrollFocusedIntoView').length - 1)
      .toBeGreaterThanOrEqual(6);
    const focus = read(TOOLKIT_INPUT_SCREENS[2]);
    expect(focus).toContain('paddingBottom: wordBuilderScroll.keyboardInset');
    expect(focus).toContain('20 + wordBuilderScroll.keyboardInset');
  });
});

describe('point 2: register form (password) keyboard ke upar', () => {
  const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');

  it('container par keyboard inset aur scroll content par extra jagah hai', () => {
    expect(register).toContain('useKeyboardSafeScroll');
    expect(register).toContain('paddingBottom: keyboardInset');
    expect(register).toContain('scrollPaddingAboveKeyboard(30, keyboardInset)');
  });

  it('form ke har input par focus-scroll hai, password/confirm samet', () => {
    const inputs = register.split('<TextInput').length - 1;
    const focusHandlers = register.split('onFocus={scrollFocusedIntoView}').length - 1;
    expect(inputs).toBeGreaterThanOrEqual(9);
    expect(focusHandlers).toBe(inputs);
  });
});

describe('point 7: authenticator code box mein cursor', () => {
  it('MFA gate sign-in ke baad keyboard auto kholta hai, galat code par bhi', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('mfaInputRef');
    expect(layout).toContain('autoFocus');
    // Busy band hote hi hook dobara chalta hai: galat code ke baad
    // bhi keyboard khula aur cursor code box mein wapas.
    expect(layout).toContain(
      "useAutoFocusInput(mfaInputRef, mfaStatus === 'challenge' && !mfaBusy)",
    );
    expect(layout).toContain('showSoftInputOnFocus');
    expect(layout).toContain('selectTextOnFocus');
    expect(layout).toContain("textContentType=\"oneTimeCode\"");
    // Overlay bhi keyboard ke upar rehta hai
    expect(layout).toContain('paddingBottom: 24 + mfaKeyboardInset');
  });

  it('auto-focus hook transition aur foreground return dono sambhalta hai', () => {
    const hook = read('lib/useAutoFocusInput.ts');
    expect(hook).toContain('InteractionManager.runAfterInteractions');
    expect(hook).toContain('AUTO_FOCUS_DELAYS_MS = [0, 150, 400, 800]');
    expect(hook).toContain("AppState.addEventListener('change'");
    expect(hook).toContain("state === 'active'");
  });

  it('settings mein enroll code aur disable flow focus karte hain', () => {
    const section = read('components/settings/MfaSettingsSection.tsx');
    expect(section).toContain('useAutoFocusInput(enrollCodeRef, Boolean(enrollment))');
    expect(section).toContain(
      "disableFocusTarget === 'code' ? disableCodeRef : disablePasswordRef",
    );
    expect(section).toContain("onFocus={() => setDisableFocusTarget('code')}");
    // Password ke baad Next dabane par cursor code box mein
    expect(section).toContain('disableCodeRef.current?.focus()');
    // Galat code popup band hote hi cursor code box mein wapas
    expect(section).toContain(
      'scheduleAutoFocus(() => enrollCodeRef.current?.focus())',
    );
    expect(section).toContain(
      'scheduleAutoFocus(() => disableCodeRef.current?.focus())',
    );
    expect(section.split('autoFocus').length - 1).toBeGreaterThanOrEqual(2);
    expect(section.split('showSoftInputOnFocus').length - 1).toBeGreaterThanOrEqual(3);
  });
});

describe('point 12: chat composer har phone par poora dikhe', () => {
  it('composer keyboard ke upar thoda sa upar rehta hai, safe-area ke saath', () => {
    // Keyboard band: safe area ya kam se kam 14
    expect(composerBottomPadding(0, false)).toBe(14);
    expect(composerBottomPadding(34, false)).toBe(34);
    // Keyboard khula: kam se kam 14, gesture inset ka hissa cap 20 tak
    expect(composerBottomPadding(0, true)).toBe(14);
    expect(composerBottomPadding(16, true)).toBe(16);
    expect(composerBottomPadding(48, true)).toBe(20);
    // Kharab value par bhi safe gap
    expect(composerBottomPadding(NaN, true)).toBe(14);
  });

  it('keyboard unchai badalne (emoji panel) par inset update hota hai', () => {
    const lib = read('lib/useComposerPadding.ts');
    expect(lib).toContain('keyboardDidChangeFrame');
    expect(lib).toContain('useKeyboardSafeScroll');
  });

  it('scroll padding base + inset hai, kharab value par base hi rehta hai', () => {
    expect(scrollPaddingAboveKeyboard(30, 280)).toBe(310);
    expect(scrollPaddingAboveKeyboard(30, 0)).toBe(30);
    expect(scrollPaddingAboveKeyboard(30, NaN)).toBe(30);
  });
});
