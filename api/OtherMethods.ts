import { logger } from "@/lib/logger";
import { signOutCurrentSession } from "@/lib/sessionLogout";
import { router } from "expo-router";
import Toast from "react-native-toast-message";

export const handleLogout = async () => {
  try {
    const status = await signOutCurrentSession();
    logger.info("User logged out");
    router.replace("/");
    Toast.show({
      type: status.pushTokenRemoved && status.localNotificationsCleared ? 'success' : 'info',
      text1: 'Log out successful',
      text2: status.pushTokenRemoved && status.localNotificationsCleared
        ? undefined : 'Notification cleanup could not be fully confirmed.',
      position: 'bottom',
      visibilityTime: 2500,
    });
  } catch {
    // Do not navigate to login if the authenticated session is still active.
    logger.warn('Logout failed');
    Toast.show({
      type: 'error',
      text1: 'Could not log out. Please try again.',
      position: 'bottom',
      visibilityTime: 2000
    });
  }
};

export const formatDateToLocalString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

