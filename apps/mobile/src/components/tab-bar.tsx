import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { C, G } from '@/constants/theme';

type IconName = keyof typeof Ionicons.glyphMap;

/** Glassy floating tab bar container */
export function TabBarShell({ children, bottom }: { children: React.ReactNode; bottom: number }) {
  return (
    <View style={[styles.shellWrap, { bottom }]} pointerEvents="box-none">
      <BlurView intensity={40} tint="dark" style={styles.shell} experimentalBlurMethod="dimezisBlurView">
        {children}
      </BlurView>
    </View>
  );
}

/** Regular tab: icon springs up, label fades in, gradient dot appears when focused */
export function TabButton({
  icon,
  iconFocused,
  label,
  isFocused,
  ref: _ref,
  ...props
}: TabTriggerSlotProps & { icon: IconName; iconFocused: IconName; label: string }) {
  const f = useSharedValue(isFocused ? 1 : 0);
  useEffect(() => {
    f.set(withSpring(isFocused ? 1 : 0, { damping: 13, stiffness: 180 }));
  }, [isFocused]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -4 * f.value }, { scale: 1 + 0.12 * f.value }],
  }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * f.value }));
  const dotStyle = useAnimatedStyle(() => ({ opacity: f.value, transform: [{ scaleX: f.value }] }));

  return (
    <Pressable
      {...props}
      onPress={(e) => {
        Haptics.selectionAsync();
        props.onPress?.(e);
      }}
      style={styles.tab}>
      <Animated.View style={iconStyle}>
        <Ionicons name={isFocused ? iconFocused : icon} size={24} color="#fff" />
      </Animated.View>
      <Animated.Text style={[styles.label, labelStyle]}>{label}</Animated.Text>
      <Animated.View style={[styles.dot, dotStyle]}>
        <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </Pressable>
  );
}

/** Center "create" button: gradient pill with a breathing glow */
export function CreateButton({ isFocused, ref: _ref, ...props }: TabTriggerSlotProps) {
  const glow = useSharedValue(0);
  const press = useSharedValue(1);
  useEffect(() => {
    glow.set(withRepeat(
      withSequence(
        withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1400, easing: Easing.inOut(Easing.sin) })
      ),
      -1
    ));
  }, []);
  const glowStyle = useAnimatedStyle(() => ({ opacity: 0.35 + glow.value * 0.4, transform: [{ scale: 1 + glow.value * 0.12 }] }));
  const btnStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));

  return (
    <Pressable
      {...props}
      onPressIn={() => (press.set(withSpring(0.86)))}
      onPressOut={() => (press.set(withSpring(1, { damping: 8 })))}
      onPress={(e) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        props.onPress?.(e);
      }}
      style={styles.tab}>
      <Animated.View style={[styles.createGlow, glowStyle]} />
      <Animated.View style={btnStyle}>
        <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.create}>
          <Ionicons name={isFocused ? 'close' : 'add'} size={28} color="#fff" />
        </LinearGradient>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shellWrap: { position: 'absolute', left: 12, right: 12 },
  shell: {
    height: 64,
    borderRadius: 24,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(16,16,22,0.55)',
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%' },
  label: { color: '#fff', fontSize: 10, fontWeight: '700', marginTop: 1 },
  dot: { position: 'absolute', bottom: 7, width: 16, height: 3, borderRadius: 2, overflow: 'hidden' },
  create: { width: 52, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  createGlow: { position: 'absolute', width: 58, height: 44, borderRadius: 16, backgroundColor: C.primary2 },
});
