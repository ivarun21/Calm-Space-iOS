const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

function fixture() {
  return {
    app: {
      expo: {
        version: '1.0.1',
        jsEngine: 'hermes',
        android: { package: 'com.calmspace.helpdeskapp', versionCode: 2, allowBackup: false, permissions: [], jsEngine: 'hermes' },
        plugins: [
          'expo-router',
          ['expo-build-properties', { android: { enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } }],
          './plugins/withProguardRules',
          ['expo-location', { locationWhenInUsePermission: 'SOS only' }],
        ],
        updates: { enabled: false },
        extra: { expoPushProjectId: '346bfa06-6746-4ad2-8bd2-54bfed189daa' },
      },
    },
    pkg: {
      dependencies: { expo: '~55.0.28', 'expo-router': '~55.0.17' },
    },
  };
}

describe('local Android Studio release preflight', () => {
  it('accepts a correct offline Gradle configuration', () => {
    expect(verifyAndroidRelease(fixture()).errors).toEqual([]);
  });

  it('blocks accidental changes to the Google Play application ID', () => {
    const config = fixture();
    config.app.expo.android.package = 'com.other.app';
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('applicationId');
  });

  it('blocks re-enabling cloud OTA updates accidentally', () => {
    const config = fixture();
    config.app.expo.updates.enabled = true;
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('Remote Expo Updates');
  });

  it('blocks removal of Expo SDK or Router required by the current app', () => {
    const config = fixture();
    delete config.pkg.dependencies['expo-router'];
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('Expo SDK and Expo Router');
  });

  it('blocks missing version/versionCode and re-enabled backup', () => {
    const config = fixture();
    delete config.app.expo.version;
    config.app.expo.android.versionCode = 0;
    config.app.expo.android.allowBackup = true;
    const errors = verifyAndroidRelease(config).errors.join(' ');
    expect(errors).toContain('expo.version');
    expect(errors).toContain('versionCode');
    expect(errors).toContain('allowBackup');
  });

  it('blocks shipping without the SOS location plugin or with unused dangerous permissions', () => {
    const config = fixture();
    config.app.expo.plugins = ['expo-router'];
    config.app.expo.android.permissions = ['android.permission.RECORD_AUDIO'];
    const errors = verifyAndroidRelease(config).errors.join(' ');
    expect(errors).toContain('expo-location');
    expect(errors).toContain('RECORD_AUDIO');
  });

  it('blocks release without R8 obfuscation, Hermes, or the proguard plugin', () => {
    const config = fixture();
    config.app.expo.plugins = config.app.expo.plugins.filter(
      (p) => !(Array.isArray(p) && p[0] === 'expo-build-properties') && p !== './plugins/withProguardRules'
    );
    config.app.expo.jsEngine = 'jsc';
    const errors = verifyAndroidRelease(config).errors.join(' ');
    expect(errors).toContain('enableMinifyInReleaseBuilds');
    expect(errors).toContain('enableShrinkResourcesInReleaseBuilds');
    expect(errors).toContain('withProguardRules');
    expect(errors).toContain('hermes');
  });

  it('blocks the silently-ignored proguardRules build property', () => {
    const config = fixture();
    config.app.expo.plugins[1][1].android.proguardRules = '-include ./proguard-rules.pro';
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('silently ignored');
  });

  it('warns about an invalid push project ID without blocking a local build', () => {
    const config = fixture();
    config.app.expo.extra.expoPushProjectId = 'not-a-uuid';
    const result = verifyAndroidRelease(config);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join(' ')).toContain('Push Service');
  });
});
