import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOutUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { C, G } from '@/constants/theme';

type IconName = keyof typeof Ionicons.glyphMap;
type Sat = { icon: IconName; colors: readonly [string, string] };

const HERO = 300;
const BADGE = 108;
const CHIP = 42;

const INNER: Sat[] = [
  { icon: 'play', colors: G.brand },
  { icon: 'heart', colors: [C.like, C.primary2] },
  { icon: 'chatbubble-ellipses', colors: G.ai },
];
const OUTER: Sat[] = [
  { icon: 'sparkles', colors: G.ai },
  { icon: 'trophy', colors: G.points },
  { icon: 'scan', colors: [C.ai2, C.ai] },
  { icon: 'share-social', colors: G.brand },
];

/** Linear forever-spin shared value (0→1) */
function useSpin(duration: number) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.set(withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false));
  }, [v, duration]);
  return v;
}

/** A rotating ring with icon chips riding on it; the chips counter-rotate so icons stay upright */
function Orbit({
  radius,
  duration,
  reverse,
  dashed,
  items,
  offset,
  delay,
}: {
  radius: number;
  duration: number;
  reverse?: boolean;
  dashed?: boolean;
  items: Sat[];
  offset: number;
  delay: number;
}) {
  const spin = useSpin(duration);
  const dir = reverse ? -1 : 1;
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${dir * spin.value * 360}deg` }] }));
  const uprightStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${-dir * spin.value * 360}deg` }] }));

  return (
    <Animated.View
      style={[
        styles.ring,
        { width: radius * 2, height: radius * 2, borderRadius: radius, borderStyle: dashed ? 'dashed' : 'solid' },
        ringStyle,
      ]}>
      {items.map((it, i) => {
        const a = offset + (i / items.length) * Math.PI * 2;
        return (
          <Animated.View
            key={it.icon}
            entering={ZoomIn.delay(delay + i * 140).springify().damping(11)}
            style={[styles.chipPos, { left: radius + radius * Math.cos(a) - CHIP / 2, top: radius + radius * Math.sin(a) - CHIP / 2 }]}>
            <Animated.View style={uprightStyle}>
              <LinearGradient colors={it.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.chip}>
                <Ionicons name={it.icon} size={19} color="#fff" />
              </LinearGradient>
            </Animated.View>
          </Animated.View>
        );
      })}
    </Animated.View>
  );
}

/** Sonar ring that expands out of the badge and fades */
function Ripple({ delay }: { delay: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withDelay(delay, withRepeat(withTiming(1, { duration: 2700, easing: Easing.out(Easing.quad) }), -1, false)));
  }, [p, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.5 * (1 - p.value),
    transform: [{ scale: 1 + p.value * 1.5 }],
  }));
  return <Animated.View style={[styles.ripple, style]} />;
}

/** Central paw badge: breathing glow + a light sheen sweeping across */
function Badge() {
  const breath = useSharedValue(0);
  const sheen = useSharedValue(0);
  useEffect(() => {
    breath.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }), -1, true));
    sheen.set(
      withRepeat(
        withSequence(withTiming(0, { duration: 1400 }), withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) })),
        -1,
        false
      )
    );
  }, [breath, sheen]);

  const badgeStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + breath.value * 0.06 }] }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.18 + breath.value * 0.14,
    transform: [{ scale: 1 + breath.value * 0.12 }],
  }));
  const sheenStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -BADGE + sheen.value * BADGE * 2.2 }, { rotate: '20deg' }],
  }));

  return (
    <View style={styles.center}>
      <Animated.View style={[styles.glowWrap, glowStyle]}>
        <LinearGradient colors={G.brand} style={styles.glow} />
      </Animated.View>
      <Animated.View style={badgeStyle}>
        <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.badge}>
          <Ionicons name="paw" size={52} color="#fff" />
          <Animated.View style={[styles.sheen, sheenStyle]} />
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

export function HeroOrbit() {
  return (
    <Animated.View entering={ZoomIn.springify().damping(13)} style={styles.hero} pointerEvents="none">
      <Ripple delay={0} />
      <Ripple delay={900} />
      <Ripple delay={1800} />
      <Orbit radius={140} duration={26000} reverse dashed items={OUTER} offset={-Math.PI / 4} delay={500} />
      <Orbit radius={92} duration={14000} items={INNER} offset={-Math.PI / 2} delay={300} />
      <Badge />
    </Animated.View>
  );
}

const FEATURES: { icon: IconName; text: string; color: string }[] = [
  { icon: 'videocam', text: 'Dog-only reels, made for scrolling', color: C.primary },
  { icon: 'sparkles', text: 'AI breed scanner & smart search', color: C.ai2 },
  { icon: 'trophy', text: 'Earn Paw Points → TIKS', color: C.points },
  { icon: 'chatbubble-ellipses', text: 'PawPal, your AI dog coach', color: C.ai },
];

/** One feature at a time, sliding up */
export function FeatureTicker() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((v) => (v + 1) % FEATURES.length), 2600);
    return () => clearInterval(id);
  }, []);
  const f = FEATURES[i];
  return (
    <View style={styles.ticker}>
      <Animated.View key={i} entering={FadeInDown.springify().damping(14)} exiting={FadeOutUp.duration(220)} style={styles.tickerRow}>
        <Ionicons name={f.icon} size={16} color={f.color} />
        <Text style={styles.tickerText}>{f.text}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { width: HERO, height: HERO, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  chipPos: { position: 'absolute', width: CHIP, height: CHIP },
  chip: {
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  ripple: {
    position: 'absolute',
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    borderWidth: 2,
    borderColor: C.primary2,
  },
  glowWrap: { position: 'absolute' },
  glow: { width: BADGE * 1.9, height: BADGE * 1.9, borderRadius: BADGE },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  sheen: { position: 'absolute', top: -20, bottom: -20, width: 26, backgroundColor: 'rgba(255,255,255,0.35)' },
  ticker: { height: 26, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  tickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tickerText: { color: C.textDim, fontSize: 14, fontWeight: '600' },
});
