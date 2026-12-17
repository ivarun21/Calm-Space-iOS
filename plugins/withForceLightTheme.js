/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * The app is bright-theme only. userInterfaceStyle "light" covers React
 * Native, but native Android surfaces (dropdown popups, dialogs) follow
 * the activity theme, which Expo generates as DayNight — so on a phone
 * in dark mode the registration month dropdown turned black. This
 * plugin pins the Android theme to Light on every prebuild and removes
 * any values-night resources so nothing in the app changes with the
 * phone's dark mode.
 */
const fs = require('fs');
const path = require('path');
const { withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

const LIGHT_ITEMS = {
  'android:forceDarkAllowed': 'false',
  'android:windowLightStatusBar': 'true',
  'android:windowLightNavigationBar': 'true',
  'android:statusBarColor': '#FFFFFF',
  'android:navigationBarColor': '#FFFFFF',
  'android:windowBackground': '#FFFFFF',
};

function applyForceLightTheme(styles) {
  const resources = styles.resources || (styles.resources = {});
  const styleList = resources.style || (resources.style = []);
  let appTheme = styleList.find((s) => s.$ && s.$.name === 'AppTheme');
  if (!appTheme) {
    appTheme = { $: { name: 'AppTheme' }, item: [] };
    styleList.push(appTheme);
  }
  appTheme.$.parent = 'Theme.AppCompat.Light.NoActionBar';
  const items = appTheme.item || (appTheme.item = []);
  for (const [name, value] of Object.entries(LIGHT_ITEMS)) {
    const existing = items.find((i) => i.$ && i.$.name === name);
    if (existing) existing._ = value;
    else items.push({ $: { name }, _: value });
  }
  return styles;
}

function withForceLightTheme(config) {
  config = withAndroidStyles(config, (modConfig) => {
    modConfig.modResults = applyForceLightTheme(modConfig.modResults);
    return modConfig;
  });

  // Drop night-mode resources a template/plugin may generate so Android
  // has no dark variant of any colour or style to switch to.
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const nightDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'values-night'
      );
      await fs.promises.rm(nightDir, { recursive: true, force: true });
      return modConfig;
    },
  ]);

  return config;
}

module.exports = withForceLightTheme;
module.exports.applyForceLightTheme = applyForceLightTheme;
module.exports.LIGHT_ITEMS = LIGHT_ITEMS;
