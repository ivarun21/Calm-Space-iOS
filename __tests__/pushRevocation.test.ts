import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';
import {
  registerForPushNotificationsAsync,
  revokeCurrentDevicePushToken,
  beginPushLogout,
  endPushLogout,
  clearLocalNotificationsAfterLogout,
} from '@/lib/notificationService';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: 'standalone',
    executionEnvironment: 'standalone',
    expoConfig: { extra: { expoPushProjectId: 'test-project' } },
  },
}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  dismissAllNotificationsAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(),
  setBadgeCountAsync: jest.fn(),
  AndroidImportance: { MAX: 5 },
}));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser: jest.fn() }, from: jest.fn() },
}));

describe('current-device push token revocation', () => {
  const from = supabase.from as jest.Mock;
  const getUser = supabase.auth.getUser as jest.Mock;
  const upsert = jest.fn();
  const deleteFn = jest.fn();
  const eqOne = jest.fn();
  const eqTwo = jest.fn();
  const select = jest.fn();
  const maybeSingle = jest.fn();
  const token = 'ExpoPushToken[device-42]';

  beforeEach(() => {
    jest.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: 'user-one' } }, error: null });
    (Notifications.setNotificationChannelAsync as jest.Mock).mockResolvedValue(undefined);
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    (Notifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: token });
    (Notifications.dismissAllNotificationsAsync as jest.Mock).mockResolvedValue(undefined);
    (Notifications.cancelAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue(undefined);
    (Notifications.setBadgeCountAsync as jest.Mock).mockResolvedValue(true);
    upsert.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: { user_id: 'user-one', push_token: token }, error: null });
    select.mockReturnValue({ maybeSingle });
    eqTwo.mockReturnValue({ select });
    eqOne.mockReturnValue({ eq: eqTwo });
    deleteFn.mockReturnValue({ eq: eqOne });
    from.mockReturnValue({ upsert, delete: deleteFn });
  });

  it('revokes only the current account and device token with a confirmed row', async () => {
    expect(await registerForPushNotificationsAsync('user-one')).toBe(token);
    expect(await revokeCurrentDevicePushToken('user-one')).toBe(true);
    expect(eqOne).toHaveBeenCalledWith('user_id', 'user-one');
    expect(eqTwo).toHaveBeenCalledWith('push_token', token);
    expect(select).toHaveBeenCalledWith('user_id, push_token');
  });

  it('fails closed when the returned deletion row belongs to another account', async () => {
    maybeSingle.mockResolvedValue({ data: { user_id: 'user-two', push_token: token }, error: null });
    expect(await revokeCurrentDevicePushToken('user-one')).toBe(false);
  });

  it('does not call storage if the authenticated account changes', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-two' } }, error: null });
    expect(await revokeCurrentDevicePushToken('user-one')).toBe(false);
    expect(deleteFn).not.toHaveBeenCalled();
  });

  it('blocks registration during logout and never stores a new token', async () => {
    beginPushLogout('user-one');
    try {
      expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
      expect(upsert).not.toHaveBeenCalled();
    } finally {
      endPushLogout('user-one');
    }
  });

  it('clears delivered and scheduled local notifications and badge', async () => {
    expect(await clearLocalNotificationsAfterLogout()).toBe(true);
    expect(Notifications.dismissAllNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.setBadgeCountAsync).toHaveBeenCalledWith(0);
  });

  it('reports incomplete local cleanup and still attempts remaining steps', async () => {
    (Notifications.dismissAllNotificationsAsync as jest.Mock).mockRejectedValue(new Error('OS denied'));
    expect(await clearLocalNotificationsAfterLogout()).toBe(false);
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.setBadgeCountAsync).toHaveBeenCalledWith(0);
  });
});
