import { Ionicons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView, type VideoPlayer, type VideoSource } from 'expo-video';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionRail } from '@/components/feed/action-rail';
import { DogThought } from '@/components/feed/dog-thought';
import { HeartBursts, makeBurst, type Burst } from '@/components/motion/heart-burst';
import { C, G, TAB_BAR_HEIGHT } from '@/constants/theme';
import { api } from '@/lib/api';
import { reportView, useToggleFollow, useToggleLike } from '@/lib/queries';
import type { FeedVideo } from '@/lib/types';

interface Props {
  video: FeedVideo;
  height: number;
  isActive: boolean;
  /** Mount a player (active ±1) — others show only the poster to save memory */
  shouldLoad: boolean;
  onOpenComments: (id: string) => void;
  onMore: (video: FeedVideo) => void;
}

const DOUBLE_TAP_MS = 260;

// Player control lives outside the component: the player is an external native object,
// so mutating it here keeps React Compiler's purity rules happy.
function startPlayback(p: VideoPlayer) {
  p.play();
}
function stopPlayback(p: VideoPlayer) {
  p.pause();
  try {
    p.currentTime = 0;
  } catch {}
}

function VideoCardBase({ video, height, isActive, shouldLoad, onOpenComments, onMore }: Props) {
  const source = useMemo<VideoSource>(
    () => (shouldLoad && video.hlsUrl ? { uri: video.hlsUrl, contentType: 'hls', useCaching: false } : null),
    [shouldLoad, video.hlsUrl]
  );
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });

  const [userPaused, setUserPaused] = useState(false);
  // Clear a manual pause whenever the card becomes (in)active — adjusted during render, not in an effect
  const [wasActive, setWasActive] = useState(isActive);
  if (wasActive !== isActive) {
    setWasActive(isActive);
    setUserPaused(false);
  }
  const [firstFrame, setFirstFrame] = useState(false);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const lastTap = useRef(0);
  const singleTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSince = useRef<number | null>(null);

  const insets = useSafeAreaInsets();
  const barSpace = TAB_BAR_HEIGHT + Math.max(insets.bottom, 10);
  const like = useToggleLike();
  const follow = useToggleFollow();

  // Play only the active card; reset & report watch-time when it scrolls away
  useEffect(() => {
    if (isActive) {
      startPlayback(player);
      activeSince.current = Date.now();
    } else {
      stopPlayback(player);
      if (activeSince.current) {
        reportView(video.id, (Date.now() - activeSince.current) / 1000);
        activeSince.current = null;
      }
    }
  }, [isActive, player, video.id]);

  // ---- progress bar ----
  const { currentTime } = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  const progress = useSharedValue(0);
  const duration = player.duration || video.durationSec || 0;
  useEffect(() => {
    progress.set(withTiming(duration > 0 ? Math.min(1, currentTime / duration) : 0, { duration: 250, easing: Easing.linear }));
  }, [currentTime, duration, progress]);
  const progressStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  // ---- gestures: single tap = pause, double tap = like + burst ----
  const onTap = (e: GestureResponderEvent) => {
    const now = Date.now();
    const { locationX: x, locationY: y } = e.nativeEvent;
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      if (singleTapTimer.current) clearTimeout(singleTapTimer.current);
      setBursts((b) => [...b, makeBurst(x, y)]);
      if (!video.likedByMe) like.mutate({ id: video.id, like: true });
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
    singleTapTimer.current = setTimeout(() => {
      const pause = !userPaused;
      setUserPaused(pause);
      if (pause) player.pause();
      else player.play();
    }, DOUBLE_TAP_MS);
  };

  const onShare = async () => {
    const r = await Share.share({ message: `Watch @${video.author.handle} on TikDogs 🐶 https://tikdogs.com/v/${video.id}` });
    if (r.action === Share.sharedAction) api.post(`/videos/${video.id}/share`).catch(() => {});
  };

  return (
    <View style={[styles.card, { height }]}>
      {shouldLoad && (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
          surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
          onFirstFrameRender={() => setFirstFrame(true)}
        />
      )}
      {!firstFrame && video.thumbnailUrl && (
        <Animated.View exiting={FadeOut.duration(250)} style={StyleSheet.absoluteFill}>
          <Image source={video.thumbnailUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
        </Animated.View>
      )}

      <LinearGradient colors={G.scrimTop} style={styles.scrimTop} pointerEvents="none" />
      <LinearGradient colors={G.scrimBottom} style={styles.scrimBottom} pointerEvents="none" />

      <Pressable style={StyleSheet.absoluteFill} onPress={onTap}>
        <HeartBursts bursts={bursts} onDone={(id) => setBursts((b) => b.filter((x) => x.id !== id))} />
      </Pressable>

      {userPaused && (
        <Animated.View entering={ZoomIn.springify().damping(12)} exiting={FadeOut} style={styles.pauseIcon} pointerEvents="none">
          <Ionicons name="play" size={72} color="rgba(255,255,255,0.85)" />
        </Animated.View>
      )}

      <View style={[styles.rail, { bottom: barSpace + 40 }]}>
        <ActionRail
          video={video}
          isActive={isActive && !userPaused}
          onLike={() => like.mutate({ id: video.id, like: !video.likedByMe })}
          onComment={() => onOpenComments(video.id)}
          onShare={onShare}
          onFollow={() => follow.mutate({ userId: video.author.id, follow: !video.followingAuthor })}
          onMore={() => onMore(video)}
        />
      </View>

      <View style={[styles.meta, { bottom: barSpace + 30 }]} pointerEvents="box-none">
        {!!video.dogThought && <DogThought text={video.dogThought} visible={isActive && !userPaused} />}
        <Text style={styles.handle}>@{video.author.handle}</Text>
        {!!video.caption && <Caption text={video.caption} />}
        {video.breeds.length > 0 && isActive && (
          <Animated.View entering={FadeIn.delay(400)} style={styles.chips}>
            {video.breeds.slice(0, 2).map((b) => (
              <LinearGradient key={b} colors={G.ai} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.chip}>
                <Ionicons name="sparkles" size={11} color="#fff" />
                <Text style={styles.chipText}>{b}</Text>
              </LinearGradient>
            ))}
          </Animated.View>
        )}
        {!!video.credit && <Text style={styles.credit}>{video.credit}</Text>}
      </View>

      <View style={[styles.track, { bottom: barSpace + 12 }]}>
        <Animated.View style={[styles.trackFill, progressStyle]} />
      </View>
    </View>
  );
}

/** Caption with #hashtags highlighted */
function Caption({ text }: { text: string }) {
  const parts = text.split(/(#[\p{L}\p{N}_]+)/u);
  return (
    <Text style={styles.caption} numberOfLines={3}>
      {parts.map((p, i) =>
        p.startsWith('#') ? (
          <Text key={i} style={styles.tag}>
            {p}
          </Text>
        ) : (
          p
        )
      )}
    </Text>
  );
}

export const VideoCard = memo(VideoCardBase);

const styles = StyleSheet.create({
  card: { width: '100%', backgroundColor: '#000', overflow: 'hidden' },
  scrimTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 140 },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 320 },
  pauseIcon: { position: 'absolute', alignSelf: 'center', top: '42%' },
  rail: { position: 'absolute', right: 10 },
  meta: { position: 'absolute', left: 14, right: 86, gap: 6 },
  handle: { color: '#fff', fontSize: 16, fontWeight: '800', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
  caption: { color: C.textDim, fontSize: 14, lineHeight: 19, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
  tag: { color: '#fff', fontWeight: '700' },
  chips: { flexDirection: 'row', gap: 6, marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  credit: { color: 'rgba(255,255,255,0.5)', fontSize: 10 },
  chipText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  track: { position: 'absolute', left: 14, right: 14, height: 2.5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  trackFill: { height: '100%', backgroundColor: '#fff', borderRadius: 2 },
});
