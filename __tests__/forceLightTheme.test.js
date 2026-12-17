const fs = require('fs');
const path = require('path');
const plugin = require('../plugins/withForceLightTheme');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

describe('bright theme only, phone dark mode changes nothing', () => {
  it('pins AppTheme to Light with force-dark off and white bars', () => {
    const styles = {
      resources: {
        style: [
          {
            $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' },
            item: [{ $: { name: 'android:windowBackground' }, _: '#000000' }],
          },
        ],
      },
    };
    const result = plugin.applyForceLightTheme(styles);
    const appTheme = result.resources.style[0];
    expect(appTheme.$.parent).toBe('Theme.AppCompat.Light.NoActionBar');
    const items = Object.fromEntries(appTheme.item.map((i) => [i.$.name, i._]));
    expect(items['android:forceDarkAllowed']).toBe('false');
    expect(items['android:windowLightStatusBar']).toBe('true');
    expect(items['android:windowLightNavigationBar']).toBe('true');
    expect(items['android:windowBackground']).toBe('#FFFFFF');
    expect(items['android:statusBarColor']).toBe('#FFFFFF');
    expect(items['android:navigationBarColor']).toBe('#FFFFFF');
  });

  it('creates AppTheme when the template has none', () => {
    const result = plugin.applyForceLightTheme({ resources: {} });
    expect(result.resources.style[0].$.parent).toContain('Light');
  });

  it('app.json stays light and registers the plugin', () => {
    const appJson = JSON.parse(read('app.json'));
    expect(appJson.expo.userInterfaceStyle).toBe('light');
    expect(appJson.expo.plugins).toContain('./plugins/withForceLightTheme');
  });

  it('registration month uses our light popup, not the native dropdown', () => {
    const screen = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(screen).not.toContain('@react-native-picker/picker');
    expect(screen).toContain('monthModalVisible');
    expect(screen).toContain('Select Month');
  });

  it('no screen uses the native picker or native alert', () => {
    const dirs = ['src', 'components', 'lib', 'app'];
    const offenders = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(rel);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const text = read(rel);
          if (text.includes('@react-native-picker/picker')) offenders.push(rel);
          if (/import\s*\{[^}]*\bAlert\b[^}]*\}\s*from\s*'react-native'/.test(text)) offenders.push(rel);
        }
      }
    };
    dirs.forEach(walk);
    expect(offenders).toEqual([]);
  });

  it('inputs default to light keyboard, selection and placeholder', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("keyboardAppearance: 'light'");
    expect(layout).toContain('selectionColor: Colors.primary');
    expect(layout).toContain('placeholderTextColor: Colors.textLight');
  });
});
