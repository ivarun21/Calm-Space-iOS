import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';

// Halka fade + upar ki taraf slide: tab/screen badalte time
// jhatka nahi lagta, purane phone par bhi bhaari nahi hai.
export default function SmoothFadeIn({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress]);

  return (
    <Animated.View
      style={[
        { flex: 1 },
        style,
        {
          opacity: progress,
          transform: [{
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [8, 0],
            }),
          }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
