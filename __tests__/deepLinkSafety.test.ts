import { sanitizeDeepLinkPath } from '@/lib/deepLinkSafety';

describe('sanitizeDeepLinkPath', () => {
  it('allows known routes', () => {
    expect(sanitizeDeepLinkPath('/student/student-home')).toBe('/student/student-home');
    expect(sanitizeDeepLinkPath('/help')).toBe('/help');
    expect(sanitizeDeepLinkPath('/')).toBe('/');
  });

  it('handles full scheme URLs', () => {
    expect(sanitizeDeepLinkPath('calmspace://student/student-home')).toBe(
      '/student/student-home',
    );
  });

  it('rejects unknown routes to home', () => {
    expect(sanitizeDeepLinkPath('/wp-admin')).toBe('/');
    expect(sanitizeDeepLinkPath('calmspace://evil/phish')).toBe('/');
    expect(sanitizeDeepLinkPath('')).toBe('/');
    // Empty/root links from the OS must land on login/home, never unmatched.
    expect(sanitizeDeepLinkPath('calmspace://')).toBe('/');
    expect(sanitizeDeepLinkPath('calmspace:///')).toBe('/');
  });

  it('rejects traversal and encoded segments', () => {
    expect(sanitizeDeepLinkPath('/student/../admin')).toBe('/');
    expect(sanitizeDeepLinkPath('/student/%2e%2e/admin')).toBe('/');
  });

  it('keeps only allowlisted params with valid shapes', () => {
    expect(
      sanitizeDeepLinkPath('/reset-password?type=recovery&access_token=secret'),
    ).toBe('/reset-password?type=recovery');
    expect(
      sanitizeDeepLinkPath('/student/student-home?registration=241302262&redirect=https://evil.example'),
    ).toBe('/student/student-home?registration=241302262');
    expect(sanitizeDeepLinkPath('/reset-password?type=admin')).toBe('/reset-password');
  });

  describe('password recovery credentials', () => {
    const accessToken = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature-part';
    const refreshToken = 'refresh-token_1234567890';

    it('forwards fragment recovery tokens to the reset screen only', () => {
      expect(
        sanitizeDeepLinkPath(
          `calmspace://reset-password#access_token=${accessToken}&expires_in=3600&refresh_token=${refreshToken}&token_type=bearer&type=recovery`,
        ),
      ).toBe(
        `/reset-password?type=recovery&access_token=${encodeURIComponent(accessToken)}&refresh_token=${refreshToken}`,
      );
    });

    it('forwards a PKCE code to the reset screen only', () => {
      expect(sanitizeDeepLinkPath('calmspace://reset-password?code=pkce-code_123456'))
        .toBe('/reset-password?code=pkce-code_123456');
      expect(sanitizeDeepLinkPath('/student/student-home?code=pkce-code_123456'))
        .toBe('/student/student-home');
      expect(sanitizeDeepLinkPath('/admin/admin-home?code=pkce-code_123456'))
        .toBe('/admin/admin-home');
    });

    it('strips recovery tokens aimed at any other route', () => {
      expect(
        sanitizeDeepLinkPath(
          `/student/student-home#access_token=${accessToken}&refresh_token=${refreshToken}&type=recovery`,
        ),
      ).toBe('/student/student-home');
      expect(
        sanitizeDeepLinkPath(
          `/reset-password/extra#access_token=${accessToken}&refresh_token=${refreshToken}&type=recovery`,
        ),
      ).toBe('/reset-password/extra');
    });

    it('requires a complete, well-shaped recovery credential set', () => {
      // Missing refresh token.
      expect(
        sanitizeDeepLinkPath(`/reset-password#access_token=${accessToken}&type=recovery`),
      ).toBe('/reset-password');
      // Not a recovery link.
      expect(
        sanitizeDeepLinkPath(
          `/reset-password#access_token=${accessToken}&refresh_token=${refreshToken}&type=signup`,
        ),
      ).toBe('/reset-password');
      // Access token is not a JWT.
      expect(
        sanitizeDeepLinkPath(
          `/reset-password#access_token=not-a-jwt&refresh_token=${refreshToken}&type=recovery`,
        ),
      ).toBe('/reset-password');
      // Query-string tokens are never forwarded (fragment or code only).
      expect(
        sanitizeDeepLinkPath(
          `/reset-password?type=recovery&access_token=${accessToken}&refresh_token=${refreshToken}`,
        ),
      ).toBe('/reset-password?type=recovery');
    });
  });
});
