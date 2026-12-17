// One back button for the whole app: white pill, purple arrow + "Back".
// Every screen uses this so the back control looks the same everywhere,
// on light backgrounds and on purple headers alike.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Colors } from '@/constants/Colors';

interface BackButtonProps {
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export function BackButton({ onPress, style, disabled, accessibilityLabel = 'Go back' }: BackButtonProps) {
  const router = useRouter();
  return (
    <TouchableOpacity
      onPress={onPress ?? (() => router.back())}
      disabled={disabled}
      // The caller's style keeps only placement (position, margins);
      // the fixed look below wins over any old per-screen button style.
      style={[styles.button, style, styles.fixedLook, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      // Small visual pill, generous invisible tap area around it.
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
    >
      <Ionicons name="arrow-back" size={17} color={Colors.primary} />
      <Text style={styles.label} numberOfLines={1}>Back</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  fixedLook: {
    width: 'auto',
    height: 'auto',
    minWidth: 36,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.accentLight,
    backgroundColor: 'rgba(255,255,255,0.94)',
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 3,
  },
  disabled: { opacity: 0.5 },
  label: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
});
