import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { logger } from '@/lib/logger';

// Blocks screenshots on sensitive screens (journal, private chat) only
// while the screen is focused: stack screens stay mounted when covered,
// so a mount-based effect would keep blocking (or release late) after
// navigating away. Development builds stay unblocked for testing.
export function useScreenCaptureProtection(screenKey: string) {
  useFocusEffect(
    useCallback(() => {
      if (__DEV__) return undefined;
      let active = true;
      ScreenCapture.preventScreenCaptureAsync(screenKey).catch(() => {
        logger.warn('Screen capture protection unavailable');
      });
      return () => {
        if (!active) return;
        active = false;
        ScreenCapture.allowScreenCaptureAsync(screenKey).catch(() => {
          logger.warn('Screen capture protection release unavailable');
        });
      };
    }, [screenKey]),
  );
}
