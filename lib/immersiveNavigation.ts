// Immersive Android navigation bar.
// Hidden by default; an edge swipe reveals it briefly (overlay-swipe),
// then Android hides it again on its own.
import { Platform } from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';

export async function hideNavigationBar(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // Bright theme only: white bar with dark buttons even when the
    // phone is in dark mode (edge swipe reveals it briefly).
    await NavigationBar.setBackgroundColorAsync('#FFFFFF');
    await NavigationBar.setButtonStyleAsync('dark');
    await NavigationBar.setBehaviorAsync('overlay-swipe');
    await NavigationBar.setVisibilityAsync('hidden');
  } catch {
    // Older devices / Expo Go may reject this; the bar simply stays visible.
  }
}
