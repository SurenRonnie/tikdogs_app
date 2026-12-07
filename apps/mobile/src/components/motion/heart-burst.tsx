import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { C } from '@/constants/theme';

export interface Burst {
  id: number;
  x: number;
  y: number;
  tilt: number;
  paws: { angle: number; dist: number }[];
}

const PAWS = 6;

/** Create a burst at a tap point. Randomness lives here (event handler), keeping render pure. */
export function makeBurst(x: number, y: number): Burst {
  return {
    id: Date.now() + Math.random(),
    x,
    y,
    tilt: (Math.random() - 0.5) * 40,
    paws: Array.from({ length: PAWS }, (_, i) => ({
      angle: (i / PAWS) * Math.PI * 2 + Math.random() * 0.5,
      dist: 70 + Math.random() * 40,
    })),
  };
}

/** Big heart that pops at the tap point, tilts, then floats up and fades — with paw confetti */
function OneBurst({ burst, onDone }: { burst: Burst; onDone: (id: number) => void }) {
  const scale = useSharedValue(0);
  const lift = useSharedValue(0);
  const opacity = useSharedValue(1);
  const { id, tilt } = burst;

  useEffect(() => {
    scale.set(withSequence(withSpring(1.25, { damping: 6, stiffness: 260 }), withSpring(1, { damping: 12 })));
    lift.set(withDelay(350, withTiming(-140, { duration: 650, easing: Easing.in(Easing.quad) })));
    opacity.set(
      withDelay(
        450,
        withTiming(0, { duration: 550 }, (done) => {
          if (done) scheduleOnRN(onDone, id);
        })
      )
    );
  }, [scale, lift, opacity, onDone, id]);

  const heartStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: lift.value }, { scale: scale.value }, { rotate: `${tilt}deg` }],
  }));

  return (
    <View pointerEvents="none" style={[styles.anchor, { left: burst.x - 50, top: burst.y - 50 }]}>
      {burst.paws.map((p, i) => (
        <Paw key={i} angle={p.angle} dist={p.dist} />
      ))}
      <Animated.View style={heartStyle}>
        <Ionicons name="heart" size={100} color={C.like} style={styles.glow} />
      </Animated.View>
    </View>
  );
}

function Paw({ angle, dist }: { angle: number; dist: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [
      { translateX: Math.cos(angle) * dist * t.value },
      { translateY: Math.sin(angle) * dist * t.value },
      { scale: 0.4 + t.value * 0.6 },
      { rotate: `${angle * 57}deg` },
    ],
  }));
  return (
    <Animated.View style={[styles.paw, style]}>
      <Ionicons name="paw" size={22} color={C.points} />
    </Animated.View>
  );
}

export function HeartBursts({ bursts, onDone }: { bursts: Burst[]; onDone: (id: number) => void }) {
  return (
    <>
      {bursts.map((b) => (
        <OneBurst key={b.id} burst={b} onDone={onDone} />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
  paw: { position: 'absolute' },
  glow: { textShadowColor: 'rgba(255,59,92,0.7)', textShadowRadius: 24 },
});
