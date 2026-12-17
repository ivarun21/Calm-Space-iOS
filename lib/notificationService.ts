import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type * as NotificationsTypes from 'expo-notifications';
import { logger } from './logger';
import { classifyMessagePushResponse, isSupportedEventPushRequest, isSupportedMessagePushRequest } from './pushRequestSafety';
import type { EventPushType } from './pushRequestSafety';
import type { PushRequestStatus } from './pushRequestSafety';
import { shouldSuppressMessageNotification } from './notificationNavigation';

// Check if running in Expo Go
const isExpoGo = Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';

type NotificationsModule = typeof import('expo-notifications');

function getNotificationsModule(): NotificationsModule | null {
  if (isExpoGo) {
    return null;
  }

  return require('expo-notifications') as NotificationsModule;
}

// Configure notification behavior only if not in Expo Go
if (!isExpoGo) {
  getNotificationsModule()?.setNotificationHandler({
    handleNotification: async (notification) => {
      // No banner for a message from the chat already on screen, or from
      // a blocked sender.
      if (shouldSuppressMessageNotification(
        notification.request.content.data,
      )) {
        return {
          shouldShowAlert: false,
          shouldPlaySound: false,
          shouldSetBadge: false,
          shouldShowBanner: false,
          shouldShowList: false,
        };
      }
      return {
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
      };
    },
  });
}

export interface PushNotificationToken {
  user_id: string;
  push_token: string;
  platform: string;
  created_at?: string;
}

const pendingRegistrations = new Map<string, Promise<string | null>>();
const loggingOutAccounts = new Set<string>();
const savedTokens = new Map<string, string>();

const expoProjectId = () =>
  Constants.expoConfig?.extra?.expoPushProjectId ??
  Constants.expoConfig?.extra?.eas?.projectId ??
  Constants.easConfig?.projectId;

/** Stop new registrations while logout is revoking this account's device token. */
export function beginPushLogout(userId: string): void {
  loggingOutAccounts.add(userId);
}

export function endPushLogout(userId: string): void {
  loggingOutAccounts.delete(userId);
}

/** A registration started before logout must settle before revocation. */
export async function waitForPushRegistration(userId: string): Promise<void> {
  const pending = pendingRegistrations.get(userId);
  if (pending) await pending;
}

/** Deduplicate simultaneous registrations for the same authenticated account. */
export function registerForPushNotificationsAsync(userId: string): Promise<string | null> {
  if (!userId || loggingOutAccounts.has(userId)) return Promise.resolve(null);
  const ongoing = pendingRegistrations.get(userId);
  if (ongoing) return ongoing;
  const job = registerPushToken(userId);
  pendingRegistrations.set(userId, job);
  const release = () => {
    if (pendingRegistrations.get(userId) === job) pendingRegistrations.delete(userId);
  };
  // Both branches settle the cleanup promise, even if the native module
  // unexpectedly rejects. Do not create an unhandled rejected finally() chain.
  void job.then(release, release);
  return job;
}

/** The in-app notifications toggle. Default (unset) is on; only an
 * explicit 'false' opts out. A storage read failure must not block
 * registration for users who never opted out. */
async function notificationsTurnedOff(userId: string): Promise<boolean> {
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const { notificationsPrefKey } = require('./accountSettings');
    return (await AsyncStorage.getItem(notificationsPrefKey(userId))) === 'false';
  } catch {
    return false;
  }
}

/** Register for push notifications and persist only to the verified account. */
async function registerPushToken(userId: string): Promise<string | null> {
  let token: string | null = null;
  const Notifications = getNotificationsModule();

  try {
    // Respect the settings toggle no matter who asks (AuthProvider on
    // sign-in, home screen, or the toggle itself turning back on).
    if (await notificationsTurnedOff(userId)) return null;
    // Skip push notifications in Expo Go since they're not supported in SDK 53+
    if (!Notifications) {
      logger.info('Push notifications are not available in Expo Go. Use a development build for full functionality.');
      return null;
    }

    // Android 13+ requires a notification channel before permissions/token checks.
    // Keep the channel configuration consistent with our default push channel.
    // Configure notification channel for Android
    if (Platform.OS === 'android') {
      for (const [channelId, name] of [
        ['default', 'General'],
        ['messages', 'Messages'],
        ['announcements', 'Announcements'],
        ['bookings', 'Sessions'],
        ['reminders', 'Reminders'],
      ] as const) {
        await Notifications.setNotificationChannelAsync(channelId, {
          name,
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#7452C2',
        });
      }
    }

    // Check permissions but don't request them here
    const permissionStatus = await Notifications.getPermissionsAsync() as { granted: boolean };

    if (!permissionStatus.granted) {
      logger.info('Push notification permission not granted. Skipping token registration.');
      return null;
    }

    // Get push token from Expo config
    // EAS Build is not required for local Android Studio builds.
    // Preserve the Expo Push Service project identity separately from EAS.
    // Legacy fallback covers already-generated native projects until refreshed.
    const projectId = expoProjectId();

    if (!projectId) {
      logger.error('No Expo Project ID found in configuration. Push notifications will not work.');
      return null;
    }

    const pushToken = await Notifications.getExpoPushTokenAsync({
      projectId,
    });
    token = pushToken.data;

    logger.info('Push token obtained successfully');

    // Never register a token for an account that has already signed out or
    // switched during the async permission / token flow.
    const { supabase } = require('./supabase');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || authData.user?.id !== userId || loggingOutAccounts.has(userId)) {
      return null;
    }
    // The toggle may have been turned off while this registration was in
    // flight; persisting now would undo its token revocation.
    if (await notificationsTurnedOff(userId)) return null;

    // Save token to Supabase only for the authenticated account.
    const { error: dbError } = await supabase
      .from('push_tokens')
      .upsert({
        user_id: userId,
        push_token: token,
        platform: Platform.OS,
        created_at: new Date().toISOString(),
      });

    if (dbError) {
      logger.warn('Failed to persist push token');
      return null;
    }
    savedTokens.set(userId, token);
    logger.info('Push token persisted to database');

  } catch {
    logger.warn('Push registration failed');
    return null;
  }

  return token;
}

/**
 * Revoke only this device's Expo token for the authenticated account. A failed
 * or unconfirmed DELETE is never presented as successful revocation.
 * Database RLS must enforce user_id = auth.uid() for both reads and deletes.
 */
export async function revokeCurrentDevicePushToken(userId: string): Promise<boolean> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return true; // No native push token exists in Expo Go.
  if (!userId) return false;
  try {
    const { supabase } = require('./supabase');
    const { data: identity, error: authError } = await supabase.auth.getUser();
    if (authError || identity.user?.id !== userId) return false;

    let token = savedTokens.get(userId);
    if (!token) {
      const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
      if (!permission.granted) return false;
      const projectId = expoProjectId();
      if (!projectId) return false;
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    }
    if (!token) return false;
    const { data: latest, error: latestError } = await supabase.auth.getUser();
    if (latestError || latest.user?.id !== userId) return false;

    const { data: removed, error } = await supabase.from('push_tokens')
      .delete()
      .eq('user_id', userId)
      .eq('push_token', token)
      .select('user_id, push_token')
      .maybeSingle();
    if (error || removed?.user_id !== userId || removed?.push_token !== token) {
      logger.warn('Current device push-token revocation was not confirmed');
      return false;
    }
    savedTokens.delete(userId);
    return true;
  } catch {
    logger.warn('Current device push-token revocation failed');
    return false;
  }
}

/** Remove displayed and scheduled account-specific local notifications after
 * a confirmed sign-out. Never cancel them while the account is still signed in.
 */
export async function clearLocalNotificationsAfterLogout(): Promise<boolean> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return true;
  let allCleared = true;
  for (const clear of [
    () => Notifications.dismissAllNotificationsAsync(),
    () => Notifications.cancelAllScheduledNotificationsAsync(),
    () => Notifications.setBadgeCountAsync(0),
  ]) {
    try {
      await clear();
    } catch {
      allCleared = false;
    }
  }
  if (!allCleared) logger.warn('Some local notifications could not be cleared');
  return allCleared;
}

/**
 * Send a local notification (appears immediately)
 */
export async function sendLocalNotification(
  title: string,
  body: string,
  data?: any
) {
  // Skip local notifications in Expo Go to avoid warnings
  if (isExpoGo) {
    logger.debug('Local notification skipped in Expo Go');
    return;
  }

  const Notifications = getNotificationsModule();

  if (!Notifications) {
    return;
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: data || {},
      sound: true,
    },
    trigger: null, // Show immediately
  });
}

/** Keep the phone's app-icon badge in step with the unread count. */
export async function syncAppBadgeCount(count: number): Promise<void> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  try {
    await Notifications.setBadgeCountAsync(
      Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
    );
  } catch {
    // Badge is decoration; never break the message flow for it.
  }
}

/**
 * Local notification for a message that arrived while the app is
 * running (open or background). Lands in the phone's notification
 * centre on the Messages channel; tapping it carries the sender id
 * so the home screens route straight into that chat. The body stays
 * private-safe: no message text on the lock screen.
 */
export async function showIncomingMessageNotification(input: {
  senderId: string;
  senderName: string;
  badge: number;
}): Promise<void> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  try {
    const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
    if (!permission.granted) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7452C2',
      });
    }
    await Notifications.scheduleNotificationAsync({
      content: {
        title: input.senderName,
        body: 'Sent you a message',
        data: { type: 'message', senderId: input.senderId },
        sound: true,
        badge: Number.isFinite(input.badge) && input.badge > 0
          ? Math.floor(input.badge)
          : undefined,
      },
      trigger: Platform.OS === 'android'
        ? { channelId: 'messages' }
        : null,
    });
  } catch {
    logger.warn('Incoming message notification could not be shown');
  }
}

/**
 * Request a one-to-one new-message push. Only 'accepted' means Expo took
 * responsibility for a ticket, not that the device received the notification.
 * The server independently checks authenticated sender and stored message.
 */
export async function sendPushNotificationToUsers(
  userIds: string[],
  _title: string,
  _body: string,
  data?: unknown,
): Promise<PushRequestStatus> {
  if (!isSupportedMessagePushRequest(userIds, data)) {
    logger.warn('Unsupported push request; one-to-one saved messages only');
    return 'rejected';
  }
  try {
    const { supabase } = require('./supabase');
    // Do not transmit caller-supplied message text/title to an API that
    // intentionally ignores them. It uses a fixed private-safe preview.
    const { data: result, error } = await supabase.functions.invoke('send-push', {
      body: { userIds, data },
    });
    if (error) {
      logger.warn('Message push request was not accepted by the server');
      return 'rejected';
    }
    const status = classifyMessagePushResponse(result);
    if (status === 'accepted') {
      logger.info('Message push accepted by Expo; delivery not confirmed');
    } else if (status === 'no_registered_tokens') {
      logger.info('Recipient has no registered push devices');
    } else {
      logger.warn('Message push response was not confirmed');
    }
    return status;
  } catch {
    logger.warn('Message push request unavailable');
    return 'rejected';
  }
}

/**
 * Audience broadcasts are not supported by the current secure send-push
 * Edge Function. Do not enumerate profiles or send unauthorized requests.
 */
export async function sendNotificationToUserType(
  _userType: 'STUDENT' | 'EXPERT' | 'PEER' | 'ADMIN' | 'ALL',
  _title: string,
  _body: string,
  _data?: unknown,
): Promise<PushRequestStatus> {
  logger.warn('Broadcast push is unavailable until an authorized server-side flow exists');
  return 'rejected';
}

/** Announcement/booking push. Only the row id travels; the server
 * verifies the row, the actor and resolves recipients itself. */
export async function requestEventPush(
  type: EventPushType,
  id: string,
): Promise<PushRequestStatus> {
  if (!isSupportedEventPushRequest({ type, id })) return 'rejected';
  try {
    const { supabase } = require('./supabase');
    const { data: result, error } = await supabase.functions.invoke('send-push', {
      body: { data: { type, id } },
    });
    if (error) return 'rejected';
    return classifyMessagePushResponse(result);
  } catch {
    return 'rejected';
  }
}

/** Daily mood reminder (local, fires with the app closed). Scheduled
 * once per account unless the user turned notifications off; the
 * settings screen can change the hour afterwards. */
export async function ensureDailyMoodReminder(userId: string): Promise<void> {
  const Notifications = getNotificationsModule();
  if (!Notifications || !userId) return;
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const { notificationsPrefKey, reminderHourKey, reminderNotificationIdKey } =
      require('./accountSettings');
    if ((await AsyncStorage.getItem(notificationsPrefKey(userId))) === 'false') return;
    const existingId = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
    if (existingId) {
      // A stored ID whose notification is no longer scheduled (cancelled
      // elsewhere, permission revoked, OS cleanup) must not block
      // rescheduling forever. If the schedule cannot be read, trust the
      // stored ID rather than risk a duplicate reminder.
      let scheduled;
      try {
        scheduled = await Notifications.getAllScheduledNotificationsAsync();
      } catch {
        return;
      }
      if (scheduled.some((n) => n.identifier === existingId)) return;
      await AsyncStorage.removeItem(reminderNotificationIdKey(userId));
    }
    const permission = await Notifications.getPermissionsAsync() as { granted: boolean };
    if (!permission.granted) return;
    // Number(null) and Number('') are both 0, which would silently mean
    // a midnight reminder instead of the 18:00 default.
    const rawHour = await AsyncStorage.getItem(reminderHourKey(userId));
    const storedHour = rawHour == null || rawHour.trim() === '' ? NaN : Number(rawHour);
    const hour = Number.isInteger(storedHour) && storedHour >= 0 && storedHour <= 23
      ? storedHour : 18;
    // The reminders channel is normally created during push registration,
    // which runs concurrently with this; create it here too so the
    // channelId below always resolves on Android.
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('reminders', {
        name: 'Reminders',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#7452C2',
      });
    }
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Mood check-in',
        body: 'How are you feeling right now?',
        data: { type: 'mood_reminder' },
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute: 0,
        channelId: 'reminders',
      },
    });
    await AsyncStorage.setItem(reminderNotificationIdKey(userId), id);
  } catch {
    logger.warn('Daily mood reminder could not be scheduled');
  }
}

/** Cancel the daily mood reminder and clear its stored ID, so turning
 * notifications back on (or ensureDailyMoodReminder) can reschedule it.
 * The ID is only cleared once the cancel succeeds; keeping it on failure
 * lets a retry still reach the scheduled notification. */
export async function cancelDailyMoodReminder(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const { reminderNotificationIdKey } = require('./accountSettings');
    const id = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
    if (!id) return true;
    const Notifications = getNotificationsModule();
    if (Notifications) await Notifications.cancelScheduledNotificationAsync(id);
    await AsyncStorage.removeItem(reminderNotificationIdKey(userId));
    return true;
  } catch {
    logger.warn('Daily mood reminder could not be cancelled');
    return false;
  }
}

/**
 * Setup notification listeners
 */
export function setupNotificationListeners(
  onNotificationReceived?: (notification: NotificationsTypes.Notification) => void,
  onNotificationResponse?: (response: NotificationsTypes.NotificationResponse) => void
) {
  const Notifications = getNotificationsModule();

  if (!Notifications) {
    return {
      receivedSubscription: { remove: () => {} } as NotificationsTypes.Subscription,
      responseSubscription: { remove: () => {} } as NotificationsTypes.Subscription,
    };
  }

  // Notification received while app is foregrounded
  const receivedSubscription = Notifications.addNotificationReceivedListener(
    (notification) => {
      logger.debug('Notification received');
      onNotificationReceived?.(notification);
    }
  );

  // User tapped on notification
  const responseSubscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      logger.debug('Notification tapped');
      onNotificationResponse?.(response);
    }
  );

  return {
    receivedSubscription,
    responseSubscription,
  };
}

/**
 * Remove notification listeners
 */
export function removeNotificationListeners(subscriptions: {
  receivedSubscription: NotificationsTypes.Subscription;
  responseSubscription: NotificationsTypes.Subscription;
}) {
  subscriptions.receivedSubscription.remove();
  subscriptions.responseSubscription.remove();
}

/**
 * The notification response that cold-started the app, if any. Home
 * screens check this on mount so a push tap still opens the chat when
 * the tap listener was not registered yet.
 */
export async function getLastNotificationResponse(): Promise<
  NotificationsTypes.NotificationResponse | null
> {
  const Notifications = getNotificationsModule();
  if (!Notifications) return null;
  try {
    return await Notifications.getLastNotificationResponseAsync();
  } catch {
    return null;
  }
}

/** Clear the stored cold-start response once it has been handled. */
export function clearLastNotificationResponse(): void {
  const Notifications = getNotificationsModule();
  try {
    Notifications?.clearLastNotificationResponse();
  } catch {
    // Older native builds: the in-session claim set still dedupes.
  }
}
