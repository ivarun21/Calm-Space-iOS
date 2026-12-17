/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * The android/ folder is generated (gitignored), so a network security
 * config referenced by path inside android/ does not survive a clean
 * prebuild. This plugin regenerates the file on every prebuild and
 * points the AndroidManifest at it, with cleartext traffic disabled so
 * the release build only talks HTTPS (Play Store requirement for a
 * health/wellness app handling private student data).
 */
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;

function applyNetworkSecurityConfig(androidManifest) {
  const application = androidManifest.manifest.application?.[0];
  if (!application) {
    throw new Error('AndroidManifest has no <application> element');
  }
  application.$ = application.$ || {};
  application.$['android:networkSecurityConfig'] = '@xml/network_security_config';
  application.$['android:usesCleartextTraffic'] = 'false';
  return androidManifest;
}

function withNetworkSecurityConfig(config) {
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      await fs.promises.mkdir(xmlDir, { recursive: true });
      await fs.promises.writeFile(
        path.join(xmlDir, 'network_security_config.xml'),
        NETWORK_SECURITY_CONFIG_XML
      );
      return modConfig;
    },
  ]);

  config = withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyNetworkSecurityConfig(modConfig.modResults);
    return modConfig;
  });

  return config;
}

module.exports = withNetworkSecurityConfig;
module.exports.NETWORK_SECURITY_CONFIG_XML = NETWORK_SECURITY_CONFIG_XML;
module.exports.applyNetworkSecurityConfig = applyNetworkSecurityConfig;
