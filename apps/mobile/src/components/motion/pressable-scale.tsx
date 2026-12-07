import type { PropsWithChildren } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

/** Pressable that squishes on touch — used for every tappable control for a consistent "bouncy" feel */
export function PressableScale({
  children,
  style,
  scaleTo = 0.88,
  ...rest
}: PropsWithChildren<PressableProps & { style?: StyleProp<ViewStyle>; scaleTo?: number }>) {
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        s.set(withSpring(scaleTo, { damping: 15, stiffness: 400 }));
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.set(withSpring(1, { damping: 10, stiffness: 300 }));
        rest.onPressOut?.(e);
      }}>
      <Animated.View style={[style, anim]}>{children}</Animated.View>
    </Pressable>
  );
}
