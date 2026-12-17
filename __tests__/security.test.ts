import { checkUsernameExists, checkRegistrationNumberExists } from '@/api/Profile';
import { supabase } from '@/lib/supabase';

// Mock Supabase
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: jest.fn(),
    from: jest.fn(() => ({
      select: jest.fn(() => ({
        eq: jest.fn(() => ({
          maybeSingle: jest.fn(),
          count: jest.fn()
        }))
      }))
    }))
  }
}));

describe('Security Layer Checks', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Uniqueness Check RPCs', () => {
    it('should call check_username_exists RPC', async () => {
      (supabase.rpc as jest.Mock).mockResolvedValue({ data: true, error: null });
      const result = await checkUsernameExists('testuser');
      expect(supabase.rpc).toHaveBeenCalledWith('check_username_exists', { username_to_check: 'testuser' });
      expect(result).toBe(true);
    });

    it('should call check_registration_exists RPC', async () => {
      (supabase.rpc as jest.Mock).mockResolvedValue({ data: false, error: null });
      const result = await checkRegistrationNumberExists('12345');
      expect(supabase.rpc).toHaveBeenCalledWith('check_registration_exists', { reg_to_check: 12345 });
      expect(result).toBe(false);
    });
  });

  describe('Registration availability fallback safety', () => {
    const fallback = (count: number | null, error: unknown = null) => {
      (supabase.from as jest.Mock).mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockResolvedValue({ count, error }),
        }),
      });
      (supabase.rpc as jest.Mock).mockResolvedValue({
        data: null, error: { message: 'RPC unavailable' },
      });
    };

    it('does not report a username available when fallback lookup fails', async () => {
      fallback(null, { message: 'RLS denied' });
      expect(await checkUsernameExists('username')).toBe(true);
    });

    it('never falls back to anonymous profile reads for usernames', async () => {
      fallback(0);
      expect(await checkUsernameExists('username')).toBe(true);
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('rejects malformed or overflowing registration numbers before calling RPC', async () => {
      expect(await checkRegistrationNumberExists('12abc')).toBe(true);
      expect(await checkRegistrationNumberExists('9007199254740993')).toBe(true);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it('does not report a registration available if the fallback lookup fails', async () => {
      fallback(null, { message: 'Permission denied' });
      expect(await checkRegistrationNumberExists('12345')).toBe(true);
    });

    it('never falls back to anonymous profile reads for registration numbers', async () => {
      fallback(0);
      expect(await checkRegistrationNumberExists('12345')).toBe(true);
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });
});
