import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

// Halka smooth skeleton: chat load hote time khaali screen ya
// "No messages" ki jagah ye dikhta hai, phir messages fade se aate hain.
export function ChatLoadingSkeleton({ variant = 'chat' }: { variant?: 'chat' | 'inbox' }) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.9, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const rows = variant === 'inbox'
    ? [0, 1, 2, 3, 4]
    : [0, 1, 2, 3];

  return (
    <View
      style={styles.wrap}
      accessibilityLabel="Loading messages"
      accessibilityRole="progressbar"
    >
      {rows.map((row) => (
        <Animated.View
          key={row}
          style={[
            styles.row,
            variant === 'chat' && row % 2 === 1 ? styles.rowRight : null,
            { opacity: pulse },
          ]}
        >
          {variant === 'inbox' ? <View style={styles.avatar} /> : null}
          <View style={[styles.bubble, { width: `${52 + ((row * 13) % 30)}%` }]}>
            <View style={[styles.line, styles.lineWide]} />
            <View style={[styles.line, styles.lineShort]} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

// Messages aate hi halka fade: jhatke se screen nahi badalti.
export function ChatFadeIn({ children }: { children: React.ReactNode }) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(opacity, {
      toValue: 1, duration: 220, useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [opacity]);

  return <Animated.View style={{ flex: 1, opacity }}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 20,
    gap: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowRight: {
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#E2D5F0',
  },
  bubble: {
    borderRadius: 16,
    backgroundColor: '#EFE6FA',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 7,
  },
  line: {
    height: 10,
    borderRadius: 5,
    backgroundColor: '#C3A6E8',
  },
  lineWide: {
    width: '88%',
  },
  lineShort: {
    width: '55%',
  },
});
