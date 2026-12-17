import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';

// Poore app ke upar no-internet sign. Internet wapas aate hi
// banner hat jaata hai aur data taaza ho jaata hai.
export default function OfflineBanner() {
  const online = useOnline();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);
  const slide = useRef(new Animated.Value(-80)).current;
  const visible = !online || backOnline;

  useEffect(() => subscribeOnline((isOnline) => {
    if (!isOnline) {
      wasOffline.current = true;
      setBackOnline(false);
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setBackOnline(true);
      // Wapas online: saara data taaza karo.
      void queryClient.invalidateQueries();
      const timer = setTimeout(() => setBackOnline(false), 2200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }), [queryClient]);

  useEffect(() => {
    const anim = Animated.timing(slide, {
      toValue: visible ? 0 : -80,
      duration: 260,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [visible, slide]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.banner,
        { paddingTop: insets.top + 8, transform: [{ translateY: slide }] },
      ]}
      accessibilityRole="alert"
      accessibilityLabel={online ? 'Back online' : 'No internet connection'}
    >
      <View style={styles.row}>
        <Ionicons
          name={online ? 'wifi' : 'cloud-offline-outline'}
          size={18}
          color="#FFFFFF"
        />
        <Text style={styles.text}>
          {online
            ? 'Back online'
            : 'No internet connection. Check your connection.'}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    elevation: 12,
    backgroundColor: '#5C389E',
    paddingBottom: 10,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
});
