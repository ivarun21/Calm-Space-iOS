import { ageFromDob, buildDataExport, deletionGateReady, isValidCourse, isValidPhone, isValidReminderHour } from '@/lib/accountSettings';

describe('account settings validation', () => {
  it('validates Indian mobile numbers', () => {
    expect(isValidPhone('+91 98765 43210')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
  });
  it('validates course and reminder hour', () => {
    expect(isValidCourse('B.Tech CSE')).toBe(true);
    expect(isValidCourse(' ')).toBe(false);
    expect(isValidReminderHour(18)).toBe(true);
    expect(isValidReminderHour(3)).toBe(false);
  });
  it('deletion gate needs DELETE and a password', () => {
    expect(deletionGateReady('DELETE', 'secret')).toBe(true);
    expect(deletionGateReady('delete', 'secret')).toBe(false);
    expect(deletionGateReady('DELETE', '')).toBe(false);
  });
  it('computes age from DD/MM/YYYY', () => {
    expect(ageFromDob('14/12/2004', new Date(2026, 11, 14))).toBe(22);
    expect(ageFromDob('15/12/2004', new Date(2026, 11, 14))).toBe(21);
    expect(ageFromDob('31/02/2004')).toBeNull();
  });
  it('builds a JSON export', () => {
    expect(JSON.parse(buildDataExport({ profile: { name: 'Varun' }, journal: [], gratitude: [], moods: [] })).profile.name).toBe('Varun');
  });
});
