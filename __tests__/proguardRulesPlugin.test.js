const fs = require('fs');
const path = require('path');
const { MARKER, mergeProguardRules } = require('../plugins/withProguardRules');

describe('withProguardRules plugin', () => {
  it('appends repo rules after the generated defaults', () => {
    const merged = mergeProguardRules('# generated default\n-keep class a.** { *; }', '-keep class b.** { *; }');
    expect(merged).toContain('# generated default');
    expect(merged).toContain(MARKER);
    expect(merged).toContain('-keep class b.** { *; }');
  });

  it('is idempotent across repeated prebuilds', () => {
    const once = mergeProguardRules('# generated', '-keep class b.** { *; }');
    const twice = mergeProguardRules(once, '-keep class b.** { *; }');
    expect(twice).toBe(once);
    expect(twice.split(MARKER)).toHaveLength(2);
  });

  it('fails loudly when repo rules are empty', () => {
    expect(() => mergeProguardRules('# generated', '  ')).toThrow('empty');
  });

  it('repo rules keep native bridges but never blanket-keep app code', () => {
    const rules = fs.readFileSync(path.join(__dirname, '..', 'proguard-rules.pro'), 'utf8');
    for (const needed of [
      'com.facebook.hermes.**',
      'expo.modules.**',
      'com.swmansion.reanimated.**',
      'com.shopify.reactnative.skia.**',
      'com.google.firebase.messaging.**',
      'native <methods>',
    ]) {
      expect(rules).toContain(needed);
    }
    expect(rules).not.toContain('-keep class com.calmspace');
    expect(rules).not.toMatch(/-keep class \*\*/);
  });
});
