import * as fs from 'fs';
import * as path from 'path';

// Regression guard for the login modal jump/blink: Android already resizes
// the window for the keyboard (softwareKeyboardLayoutMode "resize"), so a
// KeyboardAvoidingView with behavior="height" on Android double-compensates
// and the centred modal oscillates up/down while typing.

const root = path.join(__dirname, '..');

const AUTH_SCREENS = [
  'src/features/auth/screens/LoginScreen.tsx',
  'src/features/auth/screens/StudentRegisterScreen.tsx',
  'src/features/auth/screens/ResetPasswordScreen.tsx',
];

describe('auth keyboard layout', () => {
  it.each(AUTH_SCREENS)('%s does not use behavior="height" on Android', (rel) => {
    const source = fs.readFileSync(path.join(root, rel), 'utf8');
    expect(source).not.toMatch(/Platform\.OS === 'ios' \? 'padding' : 'height'/);
    expect(source).toMatch(/Platform\.OS === 'ios' \? 'padding' : undefined/);
  });

  it('pins Android softwareKeyboardLayoutMode to resize', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    expect(appJson.expo.android.softwareKeyboardLayoutMode).toBe('resize');
  });
});
