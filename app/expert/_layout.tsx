import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

// Screen paths are organized by route groups. The stack discovers them automatically.
export default function ExpertLayout() {
  const reducedMotion = useReducedMotion();
  return <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'slide_from_right' }} />;
}
