/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Release obfuscation (R8 minify + shrink resources) is enabled through
 * expo-build-properties in app.json. The keep rules themselves live in
 * the repo-root proguard-rules.pro so they are reviewed in git, but the
 * android/ folder is generated (gitignored) and expo-build-properties
 * has no option to include an external rules file — the old
 * `proguardRules: "-include ./proguard-rules.pro"` key was not a valid
 * property and was silently ignored, so the rules never reached the
 * release build. This plugin appends the repo rules into the generated
 * android/app/proguard-rules.pro on every prebuild, idempotently.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const MARKER = '# --- Calm Space repo rules (plugins/withProguardRules.js) ---';

function mergeProguardRules(existingContents, repoRules) {
  const base = (existingContents || '').split(MARKER)[0].trimEnd();
  const rules = (repoRules || '').trim();
  if (!rules) {
    throw new Error('Repo proguard-rules.pro is empty; release obfuscation keep rules are required.');
  }
  return `${base}\n\n${MARKER}\n${rules}\n`;
}

function withProguardRules(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const repoRulesPath = path.join(projectRoot, 'proguard-rules.pro');
      const generatedPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      const repoRules = await fs.promises.readFile(repoRulesPath, 'utf8');
      let existing = '';
      try {
        existing = await fs.promises.readFile(generatedPath, 'utf8');
      } catch {
        existing = '';
      }
      await fs.promises.writeFile(generatedPath, mergeProguardRules(existing, repoRules));
      return modConfig;
    },
  ]);
}

module.exports = withProguardRules;
module.exports.MARKER = MARKER;
module.exports.mergeProguardRules = mergeProguardRules;
