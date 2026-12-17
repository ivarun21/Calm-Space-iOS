import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/constants/Colors';
import { UnreadBadge } from '@/components/chat/UnreadBadge';

export interface GlassTabItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
  /** Red unread dot with count on the icon (Messages tab). */
  badge?: number;
}

// Scroll content needs this much bottom room so the last item can
// scroll clear of the floating bar.
export const GLASS_TAB_BAR_SPACE = 104;

/**
 * Floating bright white-lavender glass pill tab bar, identical for student, expert
 * and admin. It overlays the screen (absolute) so content scrolls
 * behind it, and the pill blurs whatever passes underneath instead
 * of sitting in its own separate section.
 *
 * Android blur needs the content wrapped in a BlurTargetView and
 * handed over as blurTarget. Real blur runs on Android 12+; older
 * phones (Android 10/11) keep the translucent glass gradient, which
 * still shows content moving behind it without the heavy blur cost
 * on weak GPUs. Without a blurTarget the gradient alone is used.
 */
export function GlassTabBar({
  items,
  blurTarget,
}: {
  items: GlassTabItem[];
  blurTarget?: React.RefObject<View | null>;
}) {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  // The bar floats over content, so hide it while typing instead of
  // letting it ride up over the keyboard and cover the input.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (keyboardVisible) return null;

  return (
    <View
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}
      pointerEvents="box-none"
    >
      <View style={styles.shadow}>
        <BlurView
          intensity={40}
          tint="light"
          blurMethod="dimezisBlurViewSdk31Plus"
          blurTarget={blurTarget}
          style={styles.bar}
        >
          <LinearGradient
            colors={['rgba(255,255,255,0.94)', 'rgba(243,238,255,0.9)', 'rgba(226,213,240,0.88)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradient}
          >
            {items.map((item) => (
              <TouchableOpacity
                key={item.key}
                onPress={item.onPress}
                accessibilityRole="tab"
                accessibilityLabel={item.badge ? `${item.label}, ${item.badge} unread messages` : item.label}
                accessibilityState={{ selected: item.active }}
                style={[styles.item, item.active && styles.itemActive]}
              >
                <View style={styles.iconWrap}>
                  <Ionicons
                    name={item.icon}
                    size={24}
                    color={item.active ? Colors.brandViolet : Colors.textSecondary}
                  />
                  <UnreadBadge count={item.badge ?? 0} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.label, item.active && styles.labelActive]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </LinearGradient>
        </BlurView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 6,
    zIndex: 50,
    elevation: 50,
  },
  shadow: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    borderRadius: 999,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  bar: {
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(195,166,232,0.55)',
  },
  gradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  item: {
    flex: 1,
    minHeight: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  iconWrap: {
    position: 'relative',
  },
  itemActive: {
    backgroundColor: 'rgba(195,166,232,0.32)',
    borderWidth: 1,
    borderColor: 'rgba(165,137,232,0.65)',
  },
  label: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  labelActive: {
    color: Colors.brandViolet,
    fontWeight: 'bold',
  },
});
