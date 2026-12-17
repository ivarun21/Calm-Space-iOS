const plugin = require('../plugins/withNetworkSecurityConfig');

describe('withNetworkSecurityConfig plugin', () => {
  it('generates a cleartext-disabled config trusting only system CAs', () => {
    expect(plugin.NETWORK_SECURITY_CONFIG_XML).toContain(
      'cleartextTrafficPermitted="false"'
    );
    expect(plugin.NETWORK_SECURITY_CONFIG_XML).toContain('src="system"');
    expect(plugin.NETWORK_SECURITY_CONFIG_XML).not.toContain('src="user"');
  });

  it('points the manifest at the generated config and disables cleartext', () => {
    const manifest = { manifest: { application: [{ $: {} }] } };
    const result = plugin.applyNetworkSecurityConfig(manifest);
    const attrs = result.manifest.application[0].$;
    expect(attrs['android:networkSecurityConfig']).toBe(
      '@xml/network_security_config'
    );
    expect(attrs['android:usesCleartextTraffic']).toBe('false');
  });

  it('fails loudly when the manifest has no application element', () => {
    expect(() =>
      plugin.applyNetworkSecurityConfig({ manifest: { application: [] } })
    ).toThrow();
  });
});
