import { doSlotsOverlap, formatTime, isValidEmail, isValidPhone, truncateText } from '../lib/utils';

describe('Utility Functions', () => {
  describe('formatTime', () => {
    it('should format HH:MM:SS to 12-hour format', () => {
      expect(formatTime('09:00:00')).toBe('9:00 AM');
      expect(formatTime('13:30:00')).toBe('1:30 PM');
      expect(formatTime('00:15:00')).toBe('12:15 AM');
      expect(formatTime('9:05')).toBe('9:05 AM');
    });

    it('returns empty string for malformed or non-string input', () => {
      expect(formatTime('')).toBe('');
      expect(formatTime('9')).toBe('');
      expect(formatTime('25:99:00')).toBe('');
      expect(formatTime('ab:cd')).toBe('');
      expect(formatTime(null as unknown as string)).toBe('');
      expect(formatTime(undefined as unknown as string)).toBe('');
    });
  });

  describe('doSlotsOverlap', () => {
    it('detects overlap and adjacency correctly', () => {
      expect(doSlotsOverlap('09:00:00', '09:50:00', '09:30:00', '10:20:00')).toBe(true);
      expect(doSlotsOverlap('09:00:00', '09:50:00', '09:50:00', '10:40:00')).toBe(false);
      expect(doSlotsOverlap('09:00:00', '09:50:00', '10:00:00', '10:50:00')).toBe(false);
    });

    it('handles non-zero-padded times numerically', () => {
      expect(doSlotsOverlap('9:00', '9:50', '10:00', '10:50')).toBe(false);
      expect(doSlotsOverlap('9:00', '10:30', '10:00', '10:50')).toBe(true);
    });

    it('invalid or empty ranges never overlap', () => {
      expect(doSlotsOverlap('', '09:50:00', '09:00:00', '10:00:00')).toBe(false);
      expect(doSlotsOverlap('09:50:00', '09:00:00', '09:00:00', '10:00:00')).toBe(false);
      expect(doSlotsOverlap('25:00', '26:00', '09:00', '10:00')).toBe(false);
      expect(doSlotsOverlap(null as unknown as string, '09:50', '09:00', '10:00')).toBe(false);
    });
  });

  describe('isValidEmail', () => {
    it('should return true for valid emails', () => {
      expect(isValidEmail('test@example.com')).toBe(true);
      expect(isValidEmail('user.name@domain.org')).toBe(true);
    });

    it('should return false for invalid emails', () => {
      expect(isValidEmail('invalid-email')).toBe(false);
      expect(isValidEmail('@example.com')).toBe(false);
      expect(isValidEmail('test@')).toBe(false);
    });
  });

  describe('isValidPhone', () => {
    it('should return true for valid 10-digit phone numbers', () => {
      expect(isValidPhone('1234567890')).toBe(true);
    });

    it('should return false for invalid phone numbers', () => {
      expect(isValidPhone('12345')).toBe(false);
      expect(isValidPhone('12345678901')).toBe(false);
      expect(isValidPhone('abcdefghij')).toBe(false);
    });
  });

  describe('truncateText', () => {
    it('should truncate text longer than maxLength', () => {
      expect(truncateText('Hello World', 5)).toBe('He...');
    });

    it('should not truncate text shorter than maxLength', () => {
      expect(truncateText('Hello', 10)).toBe('Hello');
    });
  });
});
