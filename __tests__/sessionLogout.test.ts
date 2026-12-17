import { signOutCurrentSession } from '@/lib/sessionLogout';
import { supabase } from '@/lib/supabase';
import {
  beginPushLogout,
  endPushLogout,
  waitForPushRegistration,
  revokeCurrentDevicePushToken,
  clearLocalNotificationsAfterLogout,
  registerForPushNotificationsAsync,
} from '@/lib/notificationService';

jest.mock('@/lib/chatMessageCache', () => ({
  clearChatCacheForUser: jest.fn(async () => undefined),
}));

jest.mock('@/lib/screenDataCache', () => ({
  clearScreenCacheForUser: jest.fn(async () => undefined),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser: jest.fn(), signOut: jest.fn() } },
}));

jest.mock('@/lib/notificationService', () => ({
  beginPushLogout: jest.fn(),
  endPushLogout: jest.fn(),
  waitForPushRegistration: jest.fn(),
  revokeCurrentDevicePushToken: jest.fn(),
  clearLocalNotificationsAfterLogout: jest.fn(),
  registerForPushNotificationsAsync: jest.fn(),
}));

describe('account-safe logout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({
      data: { user: { id: 'account-a' } }, error: null,
    });
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null });
    (waitForPushRegistration as jest.Mock).mockResolvedValue(undefined);
    (revokeCurrentDevicePushToken as jest.Mock).mockResolvedValue(true);
    (clearLocalNotificationsAfterLogout as jest.Mock).mockResolvedValue(true);
  });

  it('waits for registration before revoking the current device and signing out', async () => {
    const order: string[] = [];
    (waitForPushRegistration as jest.Mock).mockImplementation(async () => { order.push('wait'); });
    (revokeCurrentDevicePushToken as jest.Mock).mockImplementation(async () => {
      order.push('revoke');
      return true;
    });
    (supabase.auth.signOut as jest.Mock).mockImplementation(async () => {
      order.push('signout');
      return { error: null };
    });
    const result = await signOutCurrentSession();
    expect(result).toEqual({ pushTokenRemoved: true, localNotificationsCleared: true });
    expect(order).toEqual(['wait', 'revoke', 'signout']);
    expect(beginPushLogout).toHaveBeenCalledWith('account-a');
    expect(endPushLogout).toHaveBeenCalledWith('account-a');
  });

  it('does not claim push-token cleanup success when revocation is unconfirmed', async () => {
    (revokeCurrentDevicePushToken as jest.Mock).mockResolvedValue(false);
    const result = await signOutCurrentSession();
    expect(result.pushTokenRemoved).toBe(false);
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('never signs out a different account after an account switch', async () => {
    (supabase.auth.getUser as jest.Mock)
      .mockResolvedValueOnce({ data: { user: { id: 'account-a' } }, error: null })
      .mockResolvedValueOnce({ data: { user: { id: 'account-b' } }, error: null });
    await expect(signOutCurrentSession()).rejects.toThrow('account changed');
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(endPushLogout).toHaveBeenCalledWith('account-a');
  });

  it('does not clear local notifications if sign-out fails', async () => {
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: { message: 'Network' } });
    await expect(signOutCurrentSession()).rejects.toThrow('Sign-out');
    expect(clearLocalNotificationsAfterLogout).not.toHaveBeenCalled();
    expect(registerForPushNotificationsAsync).toHaveBeenCalledWith('account-a');
  });

  it('clears local notifications after a successful signout', async () => {
    await signOutCurrentSession();
    expect(clearLocalNotificationsAfterLogout).toHaveBeenCalledTimes(1);
  });
});
