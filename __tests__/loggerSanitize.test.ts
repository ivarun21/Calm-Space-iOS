import { sanitizeForLog, scrubString } from '@/lib/logger';

describe('logger sanitization', () => {
  it('redacts sensitive keys at any depth', () => {
    const clean = sanitizeForLog({
      user: { email: 'a@b.com', registration_number: '241302262', name: 'Varun' },
      content: 'private journal entry',
      latitude: 28.6,
    }) as any;
    expect(clean.user.email).toBe('[REDACTED]');
    expect(clean.user.registration_number).toBe('[REDACTED]');
    expect(clean.user.name).toBe('Varun');
    expect(clean.content).toBe('[REDACTED]');
    expect(clean.latitude).toBe('[REDACTED]');
  });

  it('scrubs emails, JWTs and long digit runs from strings', () => {
    const jwt = `eyJ${'a'.repeat(12)}.${'b'.repeat(12)}.${'c'.repeat(12)}`;
    const out = scrubString(`mail varun@example.com token ${jwt} reg 241302262`);
    expect(out).not.toContain('varun@example.com');
    expect(out).not.toContain(jwt);
    expect(out).not.toContain('241302262');
  });

  it('reduces Errors to name + scrubbed message, no stack', () => {
    const clean = sanitizeForLog(new Error('failed for a@b.com')) as any;
    expect(clean.name).toBe('Error');
    expect(clean.message).not.toContain('a@b.com');
    expect(clean.stack).toBeUndefined();
  });
});
