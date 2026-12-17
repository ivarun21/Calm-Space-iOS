/**
 * Backend notification helper to send push notifications
 * Call this from message insertion to notify receivers even when app is closed
 */

import { logger } from './logger';
import { sendPushNotificationToUsers } from './notificationService';
import type { PushRequestStatus } from './pushRequestSafety';

interface PushNotificationData {
  receiverId: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}

/**
 * Send push notification to a user (works even when app is closed)
 */
export async function sendPushNotificationToUser({
  receiverId,
  title,
  body,
  data = {},
}: PushNotificationData): Promise<PushRequestStatus> {
  try {
    return await sendPushNotificationToUsers([receiverId], title, body, data);
  } catch {
    // Never leak private message metadata to device logs.
    logger.warn('Background push request unavailable');
    return 'rejected';
  }
}

/**
 * Send push notification when a message is sent
 */
export async function notifyNewMessage(
  receiverId: string,
  senderId: string,
  messageId: string
) {
  // Do not send sensitive message text or sender names in lock-screen previews.
  // The Edge Function authorizes this request against the saved message.
  return sendPushNotificationToUser({
    receiverId,
    title: 'New message',
    body: 'You have a new message',
    data: {
      type: 'message',
      senderId,
      messageId,
    },
  });
}
