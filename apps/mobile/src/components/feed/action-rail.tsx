import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G } from '@/constants/theme';
import { compact } from '@/lib/api';
import type { FeedVideo } from '@/lib/types';

interface Props {
  video: FeedVideo;
  isActive: boolean;
  onLike: () => void;
  onComment: () => void;
  onShare: () => void;
  onFollow: () => void;
  onMore: () => void;
}

export function ActionRail({ video, isActive, onLike, onComment, onShare, onFollow, onMore }: Props) {
  return (
    <View style={styles.rail}>
      <FollowAvatar video={video} onFollow={onFollow} />
      <LikeButton liked={video.likedByMe} count={video.stats.likes} onPress={onLike} />
      <RailButton icon="chatbubble-ellipses" label={compact(video.stats.comments)} onPress={onComment} />
      <RailButton icon="arrow-redo" label={compact(video.stats.shares)} onPress={onShare} />
      <RailButton icon="ellipsis-horizontal" label="" onPress={onMore} />
      <PawDisc spinning={isActive} uri={video.author.avatarUrl} />
    </View>
  );
}

function RailButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} style={styles.btn} hitSlop={8}>
      <Ionicons name={icon} size={34} color="#fff" style={styles.shadow} />
      <Text style={styles.label}>{label}</Text>
    </PressableScale>
  );
}

function LikeButton({ liked, count, onPress }: { liked: boolean; count: number; onPress: () => void }) {
  const pop = useSharedValue(1);
  const ring = useSharedValue(0);

  useEffect(() => {
    if (liked) {
      pop.set(withSequence(withSpring(1.35, { damping: 5, stiffness: 400 }), withSpring(1, { damping: 10 })));
      ring.set(0);
      ring.set(withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) }));
    }
  }, [liked]);

  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 1 - ring.value,
    transform: [{ scale: 0.6 + ring.value * 1.1 }],
  }));

  return (
    <PressableScale
      onPress={() => {
        Haptics.impactAsync(liked ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
        onPress();
      }}
      style={styles.btn}
      hitSlop={8}>
      <Animated.View style={[styles.ring, ringStyle]} />
      <Animated.View style={iconStyle}>
        <Ionicons name="heart" size={38} color={liked ? C.like : '#fff'} style={styles.shadow} />
      </Animated.View>
      <Text style={styles.label}>{compact(count)}</Text>
    </PressableScale>
  );
}

function FollowAvatar({ video, onFollow }: { video: FeedVideo; onFollow: () => void }) {
  const morph = useSharedValue(video.followingAuthor ? 1 : 0);
  useEffect(() => {
    morph.set(withSpring(video.followingAuthor ? 1 : 0, { damping: 12 }));
  }, [video.followingAuthor]);
  const plusStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${morph.value * 180}deg` }, { scale: 1 - morph.value * 0.15 }],
  }));

  return (
    <View style={styles.avatarWrap}>
      <LinearGradient colors={G.brand} style={styles.avatarRing}>
        <Image source={video.author.avatarUrl} style={styles.avatar} contentFit="cover" placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }} />
      </LinearGradient>
      <PressableScale
        onPress={() => {
          Haptics.selectionAsync();
          onFollow();
        }}
        style={styles.followBadgeHit}
        hitSlop={10}>
        <Animated.View style={[styles.followBadge, video.followingAuthor && { backgroundColor: C.success }, plusStyle]}>
          <Ionicons name={video.followingAuthor ? 'checkmark' : 'add'} size={16} color="#fff" />
        </Animated.View>
      </PressableScale>
    </View>
  );
}

/** Spinning "vinyl" disc with a paw — TikTok's sound disc, dog-ified */
function PawDisc({ spinning, uri }: { spinning: boolean; uri?: string }) {
  const rot = useSharedValue(0);
  useEffect(() => {
    if (spinning) {
      rot.set(withRepeat(withTiming(rot.value + 360, { duration: 4000, easing: Easing.linear }), -1, false));
    } else {
      cancelAnimation(rot);
    }
  }, [spinning]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value}deg` }] }));
  return (
    <Animated.View style={[styles.disc, style]}>
      <LinearGradient colors={['#2a2a35', '#0d0d12']} style={styles.discInner}>
        {uri ? <Image source={uri} style={styles.discImg} /> : <Ionicons name="paw" size={16} color={C.points} />}
      </LinearGradient>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rail: { alignItems: 'center', gap: 18 },
  btn: { alignItems: 'center', justifyContent: 'center' },
  label: { color: '#fff', fontSize: 13, fontWeight: '700', marginTop: 2, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 4 },
  shadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 6 },
  ring: { position: 'absolute', top: -6, width: 50, height: 50, borderRadius: 25, borderWidth: 3, borderColor: C.like },
  avatarWrap: { alignItems: 'center', marginBottom: 6 },
  avatarRing: { width: 52, height: 52, borderRadius: 26, padding: 2 },
  avatar: { flex: 1, borderRadius: 24, backgroundColor: C.surfaceHi },
  followBadgeHit: { position: 'absolute', bottom: -10 },
  followBadge: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.like, alignItems: 'center', justifyContent: 'center' },
  disc: { width: 46, height: 46, borderRadius: 23, marginTop: 4 },
  discInner: { flex: 1, borderRadius: 23, alignItems: 'center', justifyContent: 'center', borderWidth: 7, borderColor: '#1b1b22' },
  discImg: { width: 24, height: 24, borderRadius: 12 },
});
