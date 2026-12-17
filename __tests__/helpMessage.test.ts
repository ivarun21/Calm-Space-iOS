import { buildHelpFallbackRow, buildHelpMessageRow, helpSendErrorMessage, validateHelpContact } from '@/lib/helpMessage';

describe('help message', () => {
  it('builds a trimmed row with matching timestamps', () => {
    const now = new Date('2026-12-15T02:30:00.000Z');
    expect(buildHelpMessageRow('  login nahi ho raha  ', now)).toEqual({
      message: 'login nahi ho raha',
      created_at: '2026-12-15T02:30:00.000Z',
      updated_at: '2026-12-15T02:30:00.000Z',
      sender_id: null,
      sender_name: null,
      sender_type: null,
      sender_email: null,
      sender_registration_number: null,
    });
    expect(buildHelpMessageRow('help', now, { id: 'u1', name: ' Varun ', type: 'student' }))
      .toMatchObject({ sender_id: 'u1', sender_name: 'Varun', sender_type: 'STUDENT' });
    expect(buildHelpMessageRow('help', now, {
      name: 'Test One', email: ' Test@Example.com ', registrationNumber: '900000101',
    })).toMatchObject({
      sender_id: null, sender_name: 'Test One',
      sender_email: 'test@example.com', sender_registration_number: 900000101,
    });
  });

  it('help contact: name and email mandatory, registration optional', () => {
    expect(validateHelpContact({ name: '', email: 'a@b.com', registrationNumber: '' }).ok).toBe(false);
    expect(validateHelpContact({ name: 'Varun', email: '', registrationNumber: '' }).ok).toBe(false);
    expect(validateHelpContact({ name: 'Varun', email: 'galat', registrationNumber: '' }).ok).toBe(false);
    expect(validateHelpContact({ name: 'Varun', email: 'a@b.com', registrationNumber: '12a' }).ok).toBe(false);
    expect(validateHelpContact({ name: 'Varun', email: 'A@B.com', registrationNumber: '' }))
      .toEqual({ ok: true, name: 'Varun', email: 'a@b.com', registrationNumber: null });
    expect(validateHelpContact({ name: 'Varun', email: 'a@b.com', registrationNumber: '12345' }))
      .toMatchObject({ ok: true, registrationNumber: '12345' });
  });

  it('fallback row carries name/email on top of the message', () => {
    const row = buildHelpFallbackRow('login issue', new Date(), {
      name: 'Test One', email: 'test@example.com', registrationNumber: '12345',
    });
    expect(row.message).toContain('Name: Test One');
    expect(row.message).toContain('Email: test@example.com');
    expect(row.message).toContain('Registration Number: 12345');
    expect(row.message).toContain('login issue');
    expect(row).not.toHaveProperty('sender_email');
  });

  it('never surfaces raw RLS errors to the user', () => {
    const message = helpSendErrorMessage({ code: '42501' });
    expect(message).toContain('not being accepted');
    expect(message).not.toContain('row level security');
    expect(message).not.toContain('help"');
  });

  it('uses a generic retry message for other failures', () => {
    expect(helpSendErrorMessage({ code: 'PGRST000' })).toContain('check your connection');
    expect(helpSendErrorMessage(null)).toContain('check your connection');
  });
});

describe('signup registration optional + help form fields', () => {
  const fs = require('fs');
  const register = fs.readFileSync(
    'src/features/auth/screens/StudentRegisterScreen.tsx', 'utf8');
  const help = fs.readFileSync('src/features/public/screens/HelpScreen.tsx', 'utf8');
  const admin = fs.readFileSync(
    'src/features/admin/screens/AdminSettingsScreen.tsx', 'utf8');

  it('signup does not require registration number', () => {
    expect(register).toContain('Registration Number (Optional)');
    expect(register).not.toContain('!input.registrationNumber.trim()');
    expect(register).toContain('registrationValue && await checkRegistrationNumberExists');
  });

  it('help form has name, email and optional registration', () => {
    expect(help).toContain('Your Name *');
    expect(help).toContain('Your Email *');
    expect(help).toContain('Registration Number (Optional)');
    expect(help).toContain('validateHelpContact');
  });

  it('admin help shows email and registration', () => {
    expect(admin).toContain('sender_email');
    expect(admin).toContain('sender_registration_number');
  });
});
