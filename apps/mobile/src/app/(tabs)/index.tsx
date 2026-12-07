import { Ionicons } from '@expo/vector-icons';
import { FlashList, type ViewToken } from '@shopify/flash-list';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CommentSheet } from '@/components/feed/comment-sheet';
import { MoreSheet } from '@/components/feed/more-sheet';
import { VideoCard } from '@/components/feed/video-card';
import { C } from '@/constants/theme';
import { useFeed, type FeedTab } from '@/lib/queries';
import type { FeedVideo } from '@/lib/types';

const TABS: { key: FeedTab; label: string }[] = [
  { key: 'following', label: 'Following' },
  { key: 'for-you', label: 'For You' },
];

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const screenFocused = useIsFocused();
  const [tab, setTab] = useState<FeedTab>('for-you');
  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [moreFor, setMoreFor] = useState<FeedVideo | null>(null);
  const overlayOpen = !!commentsFor || !!moreFor;

  const feed = useFeed(tab);
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken<FeedVideo>[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setActive(first.index);
  }, []);

  const renderItem = useCallback(
    ({ item, index }: { item: FeedVideo; index: number }) => (
      <VideoCard
        video={item}
        height={height}
        isActive={screenFocused && index === active && !overlayOpen}
        shouldLoad={Math.abs(index - active) <= 1}
        onOpenComments={setCommentsFor}
        onMore={setMoreFor}
      />
    ),
    [height, active, screenFocused, overlayOpen]
  );

  return (
    <View style={styles.root} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 && items.length > 0 && (
        <FlashList
          data={items}
          key={tab}
          keyExtractor={(v) => v.id}
          renderItem={renderItem}
          extraData={[active, screenFocused, overlayOpen]}
          pagingEnabled
          snapToInterval={height}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          showsVerticalScrollIndicator={false}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onEndReached={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
          onEndReachedThreshold={2}
          refreshControl={
            <RefreshControl refreshing={feed.isRefetching} onRefresh={() => { feed.refetch(); }} tintColor={C.primary} progressViewOffset={insets.top + 50} />
          }
        />
      )}

      {feed.isLoading && <LoadingPaw />}
      {!feed.isLoading && items.length === 0 && (
        <EmptyState
          error={feed.isError}
          text={tab === 'following' ? 'Follow some good doggos to fill this feed 🐕' : 'No videos yet — be the first to post!'}
          onRetry={() => feed.refetch()}
        />
      )}

      <FeedTabs value={tab} onChange={(t) => { setActive(0); setTab(t); }} top={insets.top + 6} />
      <CommentSheet videoId={commentsFor} onClose={() => setCommentsFor(null)} />
      <MoreSheet video={moreFor} onClose={() => setMoreFor(null)} />
    </View>
  );
}

/** "Following | For You" with a sliding, stretching underline */
function FeedTabs({ value, onChange, top }: { value: FeedTab; onChange: (t: FeedTab) => void; top: number }) {
  const [widths, setWidths] = useState<number[]>([0, 0]);
  const [xs, setXs] = useState<number[]>([0, 0]);
  const idx = TABS.findIndex((t) => t.key === value);
  const x = useSharedValue(0);
  const w = useSharedValue(0);

  useEffect(() => {
    if (!widths[idx]) return;
    x.set(withSpring(xs[idx] + widths[idx] / 2 - 14, { damping: 16, stiffness: 200 }));
    w.set(withSequence(withTiming(40, { duration: 120 }), withSpring(28)));
  }, [idx, widths, xs]);
  const bar = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }], width: w.value }));

  return (
    <View style={[styles.tabs, { top }]} pointerEvents="box-none">
      <View style={styles.tabRow}>
        {TABS.map((t, i) => (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            onLayout={(e) => {
              const { x: lx, width } = e.nativeEvent.layout;
              setXs((a) => Object.assign([...a], { [i]: lx }));
              setWidths((a) => Object.assign([...a], { [i]: width }));
            }}
            hitSlop={10}>
            <Text style={[styles.tabText, value === t.key && styles.tabTextOn]}>{t.label}</Text>
          </Pressable>
        ))}
        <Animated.View style={[styles.underline, bar]} />
      </View>
      <View style={styles.liveBadge}>
        <Ionicons name="sparkles" size={14} color="#fff" />
      </View>
    </View>
  );
}

function LoadingPaw() {
  const s = useSharedValue(0);
  useEffect(() => {
    s.set(withRepeat(withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, []);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: 0.85 + s.value * 0.3 }, { rotate: `${-15 + s.value * 30}deg` }], opacity: 0.6 + s.value * 0.4 }));
  return (
    <View style={styles.center}>
      <Animated.View style={style}>
        <Ionicons name="paw" size={54} color={C.primary} />
      </Animated.View>
    </View>
  );
}

function EmptyState({ text, error, onRetry }: { text: string; error: boolean; onRetry: () => void }) {
  return (
    <Animated.View entering={FadeIn} style={styles.center}>
      <Ionicons name={error ? 'cloud-offline' : 'paw'} size={54} color={C.textMute} />
      <Text style={styles.emptyText}>{error ? "Can't reach TikDogs server" : text}</Text>
      <Pressable onPress={onRetry} style={styles.retry}>
        <Text style={{ color: '#fff', fontWeight: '700' }}>Retry</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  tabs: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  tabRow: { flexDirection: 'row', gap: 26, paddingBottom: 8 },
  tabText: { color: 'rgba(255,255,255,0.6)', fontSize: 17, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 4 },
  tabTextOn: { color: '#fff' },
  underline: { position: 'absolute', bottom: 0, left: 0, height: 3, borderRadius: 2, backgroundColor: '#fff' },
  liveBadge: { position: 'absolute', right: 16, top: 2, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(139,124,255,0.55)' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30 },
  emptyText: { color: C.textDim, fontSize: 15, textAlign: 'center' },
  retry: { backgroundColor: C.surfaceHi, paddingHorizontal: 22, paddingVertical: 10, borderRadius: 999 },
});
