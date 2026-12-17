import React, { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

type BubbleConfig = {
  size: number;
  left: number;
  delay: number;
  duration: number;
  color: string;
  opacity: number;
};

// A small, deterministic set of ambient bubbles avoids excessive work
// and visual jumps between Student and Expert home visits.
const BUBBLE_CONFIGS: readonly BubbleConfig[] = [
  { size: 52, left: 7,  delay: 0,    duration: 27000, color: 'rgba(165,137,232,0.30)', opacity: 0.42 },
  { size: 88, left: 28, delay: 1200, duration: 32000, color: 'rgba(246,214,124,0.20)', opacity: 0.36 },
  { size: 60, left: 56, delay: 3000, duration: 29000, color: 'rgba(138,114,214,0.24)', opacity: 0.38 },
  { size: 72, left: 81, delay: 1900, duration: 34000, color: 'rgba(226,213,240,0.35)', opacity: 0.44 },
  { size: 46, left: 15, delay: 4400, duration: 31000, color: 'rgba(226,213,240,0.35)', opacity: 0.35 },
  { size: 96, left: 68, delay: 5700, duration: 38000, color: 'rgba(165,137,232,0.30)', opacity: 0.32 },
  { size: 58, left: 44, delay: 7200, duration: 35000, color: 'rgba(246,214,124,0.20)', opacity: 0.40 },
  { size: 76, left: 89, delay: 3100, duration: 40000, color: 'rgba(138,114,214,0.24)', opacity: 0.34 },
];

type BubbleProps = {
  cfg: BubbleConfig;
  screenHeight: number;
};

const Bubble = React.memo(function Bubble({ cfg, screenHeight }: BubbleProps) {
  const progress = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - progress.value) * (screenHeight + cfg.size) - cfg.size },
      { scale: 0.6 + progress.value * 0.5 },
    ],
  }));

  useEffect(() => {
    progress.value = withDelay(
      cfg.delay,
      withRepeat(
        withTiming(1, { duration: cfg.duration, easing: Easing.linear }),
        -1,
        false
      )
    );

    // Unmounting the bubbles on blur cancels their infinite UI-thread loops.
    return () => cancelAnimation(progress);
  }, [cfg.delay, cfg.duration, progress]);

  return (
    <Reanimated.View
      style={[
        {
          position: 'absolute',
          left: `${cfg.left}%`,
          width: cfg.size,
          height: cfg.size,
          borderRadius: cfg.size / 2,
          backgroundColor: cfg.color,
          opacity: cfg.opacity,
        },
        animatedStyle,
      ]}
    />
  );
});

export const AnimatedBackground = React.memo(function AnimatedBackground() {
  const [isFocused, setIsFocused] = useState(false);
  const reducedMotion = useReducedMotion();
  const { height: screenHeight } = useWindowDimensions();

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );

  // The background never intercepts touches. Reduced-motion users see a
  // static background; off-screen routes do not keep animations alive.
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}
    >
      <LinearGradient
        colors={['#F3ECFB', '#E9DEF8', '#FBEFC4']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.4, y: 1 }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      {isFocused && !reducedMotion &&
        BUBBLE_CONFIGS.map(cfg => (
          <Bubble key={cfg.left} cfg={cfg} screenHeight={screenHeight} />
        ))}
    </View>
  );
});
