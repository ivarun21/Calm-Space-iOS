import { Linking } from 'react-native';
import {
  isSafeExternalUrl,
  openExternalUrl,
  safeMailtoUrl,
  safeTelUrl,
} from '@/lib/externalLinkSafety';

jest.mock('react-native', () => ({
  Linking: { openURL: jest.fn().mockResolvedValue(undefined) },
}));

describe('isSafeExternalUrl', () => {
  it('allows https URLs with a real host', () => {
    expect(isSafeExternalUrl('https://open.spotify.com/playlist/abc')).toBe(true);
    expect(isSafeExternalUrl('https://www.google.com/maps/search/?api=1&query=1,2')).toBe(true);
    expect(isSafeExternalUrl('https://sgtuniversity.knimbus.com/user#/')).toBe(true);
  });

  it('allows plain tel: and mailto: links', () => {
    expect(isSafeExternalUrl('tel:102')).toBe(true);
    expect(isSafeExternalUrl('tel:+918376804102')).toBe(true);
    expect(isSafeExternalUrl('mailto:student@example.com')).toBe(true);
  });

  it('blocks dangerous and unknown schemes', () => {
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeExternalUrl('intent://scan#Intent;scheme=zxing;end')).toBe(false);
    expect(isSafeExternalUrl('spotify:playlist:abc')).toBe(false);
    expect(isSafeExternalUrl('calmspace://admin/home')).toBe(false);
  });

  it('blocks http, credential-embedded, and hostless URLs', () => {
    expect(isSafeExternalUrl('http://example.com/file.pdf')).toBe(false);
    expect(isSafeExternalUrl('https://user:pass@example.com/')).toBe(false);
    expect(isSafeExternalUrl('https://localhost/admin')).toBe(false);
    expect(isSafeExternalUrl('//example.com/path')).toBe(false);
  });

  it('blocks malformed tel/mailto and whitespace smuggling', () => {
    expect(isSafeExternalUrl('tel:102;ext=9')).toBe(false);
    expect(isSafeExternalUrl('tel:+91 83768 04102')).toBe(false);
    expect(isSafeExternalUrl('mailto:a@example.com?subject=hi&body=x')).toBe(false);
    expect(isSafeExternalUrl(' https://example.com')).toBe(true);
    expect(isSafeExternalUrl('https://exa mple.com')).toBe(false);
    expect(isSafeExternalUrl('')).toBe(false);
    expect(isSafeExternalUrl(null)).toBe(false);
    expect(isSafeExternalUrl(undefined)).toBe(false);
  });
});

describe('safeTelUrl / safeMailtoUrl', () => {
  it('cleans stored phone numbers', () => {
    expect(safeTelUrl('+91 83768-04102')).toBe('tel:+918376804102');
    expect(safeTelUrl('(011) 4119 8666')).toBe('tel:01141198666');
  });

  it('rejects stored values that are not phone numbers/emails', () => {
    expect(safeTelUrl('javascript:alert(1)')).toBeNull();
    expect(safeTelUrl('')).toBeNull();
    expect(safeMailtoUrl('not-an-email')).toBeNull();
    expect(safeMailtoUrl('a@example.com?bcc=evil@example.com')).toBeNull();
    expect(safeMailtoUrl(' student@example.com ')).toBe('mailto:student@example.com');
  });
});

describe('openExternalUrl', () => {
  beforeEach(() => jest.clearAllMocks());

  it('opens allowlisted URLs', async () => {
    await expect(openExternalUrl('https://example.com/page')).resolves.toBe(true);
    expect(Linking.openURL).toHaveBeenCalledWith('https://example.com/page');
  });

  it('never opens blocked URLs', async () => {
    await expect(openExternalUrl('javascript:alert(1)')).resolves.toBe(false);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
