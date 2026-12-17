import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';
import {
  cancelDailyMoodReminder, ensureDailyMoodReminder, registerForPushNotificationsAsync,
} from '@/lib/notificationService';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: 'standalone',
    executionEnvironment: 'standalone',
    expoConfig: { extra: { expoPushProjectId: 'test-project' } },
  },
}));
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  AndroidImportance: { MAX: 5 },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: jest.fn() },
    from: jest.fn(),
  },
}));

describe('push token registration', () => {
  const channel = Notifications.setNotificationChannelAsync as jest.Mock;
  const getPermissions = Notifications.getPermissionsAsync as jest.Mock;
  const getToken = Notifications.getExpoPushTokenAsync as jest.Mock;
  const authGetUser = supabase.auth.getUser as jest.Mock;
  const from = supabase.from as jest.Mock;
  const upsert = jest.fn();
  const storageGet = AsyncStorage.getItem as jest.Mock;
  const storageSet = AsyncStorage.setItem as jest.Mock;
  const storageRemove = AsyncStorage.removeItem as jest.Mock;
  const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
  const cancelScheduled = Notifications.cancelScheduledNotificationAsync as jest.Mock;
  const getAllScheduled = Notifications.getAllScheduledNotificationsAsync as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    channel.mockResolvedValue(undefined);
    getPermissions.mockResolvedValue({ granted: true });
    getToken.mockResolvedValue({ data: 'ExpoPushToken[test-token]' });
    authGetUser.mockResolvedValue({ data: { user: { id: 'user-one' } }, error: null });
    from.mockReturnValue({ upsert });
    upsert.mockResolvedValue({ error: null });
    storageGet.mockResolvedValue(null);
    storageSet.mockResolvedValue(undefined);
    storageRemove.mockResolvedValue(undefined);
    schedule.mockResolvedValue('reminder-id');
    cancelScheduled.mockResolvedValue(undefined);
    getAllScheduled.mockResolvedValue([]);
  });

  it('creates the Android channel before checking permission', async () => {
    expect(await registerForPushNotificationsAsync('user-one')).toBe('ExpoPushToken[test-token]');
    expect(channel.mock.invocationCallOrder[0]).toBeLessThan(getPermissions.mock.invocationCallOrder[0]);
    expect(getPermissions.mock.invocationCallOrder[0]).toBeLessThan(getToken.mock.invocationCallOrder[0]);
  });

  it('passes the explicit Expo Push project ID without requiring an EAS build', async () => {
    await registerForPushNotificationsAsync('user-one');
    expect(getToken).toHaveBeenCalledWith({ projectId: 'test-project' });
  });

  it('does not report a token as registered when database persistence fails', async () => {
    upsert.mockResolvedValue({ error: { message: 'RLS denied' } });
    expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
  });

  it('does not register the token after an account switch', async () => {
    authGetUser.mockResolvedValue({ data: { user: { id: 'user-two' } }, error: null });
    expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('does not register when the notifications toggle is off', async () => {
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.notifications') ? 'false' : null);
    expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('defaults the daily mood reminder to 18:00 when no hour is stored', async () => {
    await ensureDailyMoodReminder('user-one');
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
      trigger: expect.objectContaining({ hour: 18, minute: 0, channelId: 'reminders' }),
    }));
    expect(storageSet).toHaveBeenCalledWith(
      'settings.v1.user-one.reminder_id', 'reminder-id');
  });

  it('uses the stored reminder hour when one is set', async () => {
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.reminder_hour') ? '8' : null);
    await ensureDailyMoodReminder('user-one');
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
      trigger: expect.objectContaining({ hour: 8 }),
    }));
  });

  it('reschedules when the stored reminder ID is stale', async () => {
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.reminder_id') ? 'stale-id' : null);
    getAllScheduled.mockResolvedValue([]);
    await ensureDailyMoodReminder('user-one');
    expect(storageRemove).toHaveBeenCalledWith('settings.v1.user-one.reminder_id');
    expect(schedule).toHaveBeenCalled();
  });

  it('keeps an already scheduled reminder instead of duplicating it', async () => {
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.reminder_id') ? 'existing-id' : null);
    getAllScheduled.mockResolvedValue([{ identifier: 'existing-id' }]);
    await ensureDailyMoodReminder('user-one');
    expect(schedule).not.toHaveBeenCalled();
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it('clears the stored reminder ID when cancelling the reminder', async () => {
    storageGet.mockResolvedValue('reminder-id');
    expect(await cancelDailyMoodReminder('user-one')).toBe(true);
    expect(cancelScheduled).toHaveBeenCalledWith('reminder-id');
    expect(storageRemove).toHaveBeenCalledWith('settings.v1.user-one.reminder_id');
  });

  it('keeps the stored reminder ID when cancelling fails', async () => {
    storageGet.mockResolvedValue('reminder-id');
    cancelScheduled.mockRejectedValue(new Error('native failure'));
    expect(await cancelDailyMoodReminder('user-one')).toBe(false);
    expect(storageRemove).not.toHaveBeenCalled();
  });
});
