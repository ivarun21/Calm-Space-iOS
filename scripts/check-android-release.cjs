'use strict';

// Local Android Studio/Gradle release checks. No EAS account, EAS CLI or
// cloud-build configuration is required for this workflow.
const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_ANDROID_PACKAGE = 'com.calmspace.helpdeskapp';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function verifyAndroidRelease({ app, pkg }) {
  const errors = [];
  const warnings = [];
  const expo = app?.expo;

  if (!expo || expo.android?.package !== EXPECTED_ANDROID_PACKAGE) {
    errors.push('Android applicationId differs from the existing Play package: ' + EXPECTED_ANDROID_PACKAGE);
  }
  if (expo?.updates?.enabled !== false) {
    errors.push('Remote Expo Updates must be disabled for this Android Studio-only workflow.');
  }
  if (!pkg?.dependencies?.expo || !pkg?.dependencies?.['expo-router']) {
    errors.push('Expo SDK and Expo Router are required to build the current app; do not remove them.');
  }

  if (!/^\d+\.\d+\.\d+$/.test(expo?.version ?? '')) {
    errors.push('expo.version must be a semver string (e.g. 1.0.1) for Play Store release.');
  }
  if (!Number.isInteger(expo?.android?.versionCode) || expo.android.versionCode < 1) {
    errors.push('android.versionCode must be a positive integer and increase on every Play upload.');
  }
  if (expo?.android?.allowBackup !== false) {
    errors.push('android.allowBackup must stay false so private journal/chat data cannot leave via backup.');
  }
  const pluginNames = (expo?.plugins ?? []).map((p) => (Array.isArray(p) ? p[0] : p));
  if (!pluginNames.includes('expo-location')) {
    errors.push('expo-location plugin is required: SOS location sharing needs the location permission in the manifest.');
  }
  // Release obfuscation gate: R8 minify + shrink resources must stay on,
  // Hermes bytecode must stay the JS engine, and the repo keep rules must
  // reach the generated android/ project via the local plugin.
  const buildProps = (expo?.plugins ?? []).find(
    (p) => Array.isArray(p) && p[0] === 'expo-build-properties'
  )?.[1]?.android;
  if (buildProps?.enableMinifyInReleaseBuilds !== true) {
    errors.push('expo-build-properties android.enableMinifyInReleaseBuilds must be true so R8 obfuscates the release build.');
  }
  if (buildProps?.enableShrinkResourcesInReleaseBuilds !== true) {
    errors.push('expo-build-properties android.enableShrinkResourcesInReleaseBuilds must be true for the release build.');
  }
  if ('proguardRules' in (buildProps ?? {})) {
    errors.push('expo-build-properties has no "proguardRules" option; it is silently ignored. Keep rules ship via plugins/withProguardRules.');
  }
  if (!pluginNames.includes('./plugins/withProguardRules')) {
    errors.push('plugins/withProguardRules must stay registered so proguard-rules.pro reaches the generated android/ project.');
  }
  if (expo?.jsEngine !== 'hermes' || expo?.android?.jsEngine !== 'hermes') {
    errors.push('jsEngine must stay "hermes" so the release JS ships as Hermes bytecode, not readable source.');
  }
  const dangerous = ['android.permission.RECORD_AUDIO', 'android.permission.CAMERA',
    'android.permission.READ_CONTACTS', 'android.permission.ACCESS_BACKGROUND_LOCATION'];
  for (const permission of dangerous) {
    if ((expo?.android?.permissions ?? []).includes(permission)) {
      errors.push('Unused dangerous permission must not ship: ' + permission);
    }
  }
  if (typeof expo?.extra?.expoPushProjectId !== 'string' ||
      !UUID.test(expo.extra.expoPushProjectId)) {
    warnings.push('Expo Push Service project ID is missing/invalid; remote push notifications may not work.');
  }
  if (expo?.updates?.url) {
    warnings.push('Expo Updates URL is still configured, even though remote updates are disabled.');
  }
  return { errors, warnings };
}

function run() {
  const root = path.resolve(__dirname, '..');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { errors, warnings } = verifyAndroidRelease({ app, pkg });
  const android = path.join(root, 'android');
  const wrapper = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

  if (!fs.existsSync(wrapper)) {
    errors.push('Local android/ Gradle wrapper is missing. First generate it with "npm run android:prebuild" (only if android/ does not already exist).');
  }
  warnings.push('Release signing and existing Play upload key must be checked inside Android Studio.');
  for (const message of warnings) console.warn('[Android release warning] ' + message);
  if (errors.length) {
    for (const message of errors) console.error('[Android release blocked] ' + message);
    process.exitCode = 1;
    return;
  }
  console.log('Local Android config checks passed; release signing and device testing are not verified.');
}

if (require.main === module) {
  try { run(); }
  catch {
    console.error('Unable to verify local Android release configuration.');
    process.exitCode = 1;
  }
}

module.exports = { verifyAndroidRelease };
