/**
 * Home-screen notification wiring, shared by student and
 * expert homes: rationale modal while permission is undetermined,
 * immediate push registration on grant, and message-push taps (including
 * the cold-start response) routed to the chat.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePermissions } from '@/lib/useAppPermissions';
import {
  clearLastNotificationResponse,
  getLastNotificationResponse,
  ensureDailyMoodReminder,
  registerForPushNotificationsAsync,
  removeNotificationListeners,
  setupNotificationListeners,
} from '@/lib/notificationService';
import {
  claimNotificationResponse,
  parseMessageNotificationTarget,
} from '@/lib/notificationNavigation';
import { logger } from '@/lib/logger';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { notificationsPrefKey } from '@/lib/accountSettings';
import {
  startUnreadMessageWatcher,
  stopUnreadMessageWatcher,
} from '@/lib/unreadMessages';

interface HomeNotificationOptions {
  userId: string | null | undefined;
  onMessageTap: (senderId: string) => void;
  onMoodTap: () => void;
  onEventTap?: (type: 'announcement' | 'booking') => void;
}

export function useHomeNotifications({
  userId,
  onMessageTap,
  onMoodTap,
  onEventTap,
}: HomeNotificationOptions) {
  const { requestPermission, checkPermissionStatus } = usePermissions();
  const [isRationaleVisible, setIsRationaleVisible] = useState(false);
  const rationaleShownFor = useRef<string | null>(null);
  const callbacksRef = useRef({ onMessageTap, onMoodTap, onEventTap, userId });
  callbacksRef.current = { onMessageTap, onMoodTap, onEventTap, userId };

  // Unread badge + incoming-message phone notification for the whole
  // session. Started here (every role's home) and left running while
  // the user is on other screens; stopped only on sign-out.
  useEffect(() => {
    if (userId) startUnreadMessageWatcher(userId);
    else stopUnreadMessageWatcher();
  }, [userId]);

  useEffect(() => {
    let active = true;

    const handleResponse = (response: {
      notification: {
        request: { identifier: string; content: { data?: unknown } };
      };
    }) => {
      if (!claimNotificationResponse(response.notification.request.identifier)) {
        return;
      }
      const data = response.notification.request.content.data as
        | { type?: unknown }
        | undefined;
      if (data?.type === 'mood_reminder') {
        callbacksRef.current.onMoodTap();
        return;
      }
      if (data?.type === 'announcement' || data?.type === 'booking') {
        callbacksRef.current.onEventTap?.(data.type);
        return;
      }
      const target = parseMessageNotificationTarget(data);
      if (target && target.senderId !== callbacksRef.current.userId) {
        callbacksRef.current.onMessageTap(target.senderId);
      }
    };

    const init = async () => {
      const prefOff = userId && (await AsyncStorage.getItem(notificationsPrefKey(userId))) === 'false';
      if (prefOff) {
        const lastResponse = await getLastNotificationResponse();
        if (active && lastResponse) { handleResponse(lastResponse); clearLastNotificationResponse(); }
        return;
      }
      const { status } = await checkPermissionStatus('notifications');
      if (!active) return;
      if (status === 'undetermined') {
        // Ask once per mount/account; "Not Now" must not reopen it.
        const key = userId ?? 'signed-out';
        if (rationaleShownFor.current !== key) {
          rationaleShownFor.current = key;
          setIsRationaleVisible(true);
        }
      } else if (status === 'granted' && userId) {
        void registerForPushNotificationsAsync(userId).catch(() => undefined);
        void ensureDailyMoodReminder(userId).catch(() => undefined);
      } else {
        logger.debug('Notification permission not granted');
      }

      // Cold start: the tap that launched the app never hit the listener.
      const lastResponse = await getLastNotificationResponse();
      if (active && lastResponse) {
        handleResponse(lastResponse);
        clearLastNotificationResponse();
      }
    };
    // Permission/storage failures must not surface as an unhandled
    // rejection or leave the rationale state half-set.
    void init().catch(() => logger.warn('Notification setup could not finish'));

    const listeners = setupNotificationListeners(() => {}, handleResponse);
    return () => {
      active = false;
      removeNotificationListeners(listeners);
    };
  }, [checkPermissionStatus, userId]);

  const confirmRationale = useCallback(async () => {
    setIsRationaleVisible(false);
    const granted = await requestPermission('notifications');
    // Register right away on grant; do not wait for the next sign-in.
    if (granted && callbacksRef.current.userId) {
      void registerForPushNotificationsAsync(callbacksRef.current.userId).catch(() => undefined);
      void ensureDailyMoodReminder(callbacksRef.current.userId).catch(() => undefined);
    }
  }, [requestPermission]);

  const cancelRationale = useCallback(() => {
    setIsRationaleVisible(false);
  }, []);

  return { isRationaleVisible, confirmRationale, cancelRationale };
}
