import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { C } from '@/constants/theme';

/**
 * AI "what is my dog thinking" bubble: pops in after a beat, bobs gently, then tucks away.
 * Text comes from the vision model (or seeded fallback).
 */
export function DogThought({ text, visible }: { text: string; visible: boolean }) {
  const s = useSharedValue(0);
  const bob = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      s.set(withDelay(1200, withSpring(1, { damping: 11, stiffness: 160 })));
      bob.set(withRepeat(withSequence(withTiming(-4, { duration: 900, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 900, easing: Easing.inOut(Easing.sin) })), -1));
    } else {
      s.set(withTiming(0, { duration: 150 }));
    }
  }, [visible, s, bob]);

  const style = useAnimatedStyle(() => ({
    opacity: s.value,
    transform: [{ translateY: bob.value + (1 - s.value) * 14 }, { scale: 0.6 + s.value * 0.4 }],
  }));

  return (
    <Animated.View style={[styles.wrap, style]} pointerEvents="none">
      <BlurView intensity={30} tint="light" style={styles.bubble}>
        <Ionicons name="sparkles" size={12} color={C.ai} />
        <Text style={styles.text} numberOfLines={2}>
          {text}
        </Text>
      </BlurView>
      <View style={styles.tail1} />
      <View style={styles.tail2} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'flex-start', marginBottom: 4 },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.82)',
    maxWidth: 260,
  },
  text: { color: '#1a1a24', fontWeight: '700', fontSize: 13, flexShrink: 1 },
  tail1: { width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.82)', marginLeft: 14, marginTop: 3 },
  tail2: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.82)', marginLeft: 8, marginTop: 2 },
});
