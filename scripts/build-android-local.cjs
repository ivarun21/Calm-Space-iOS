'use strict';

// Runs only the checked-in/native-generated Gradle wrapper on this computer.
// Does not upload source, sign through EAS, or send anything to Expo.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const mode = process.argv[2];
if (mode !== 'aab' && mode !== 'apk') {
  console.error('Usage: node scripts/build-android-local.cjs aab|apk');
  process.exitCode = 2;
} else {
  const android = path.resolve(__dirname, '..', 'android');
  const isWindows = process.platform === 'win32';
  const wrapper = isWindows ? 'gradlew.bat' : './gradlew';
  if (!fs.existsSync(path.join(android, isWindows ? 'gradlew.bat' : 'gradlew'))) {
    console.error('Android Gradle wrapper is missing. Generate android/ first using "npm run android:prebuild" if native files do not already exist.');
    process.exitCode = 1;
  } else {
    const gradleTask = mode === 'aab' ? ':app:bundleRelease' : ':app:assembleRelease';
    console.log('Building locally with Gradle: ' + gradleTask);
    const result = spawnSync(wrapper, [gradleTask], {
      cwd: android,
      stdio: 'inherit',
      shell: isWindows,
    });
    if (result.error) {
      console.error('Could not run the local Gradle wrapper.');
      process.exitCode = 1;
    } else {
      process.exitCode = typeof result.status === 'number' ? result.status : 1;
    }
  }
}
