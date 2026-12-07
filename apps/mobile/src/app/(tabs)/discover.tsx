import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInRight,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G, TAB_BAR_HEIGHT } from '@/constants/theme';
import { compact } from '@/lib/api';
import { useAiSearch, useAiStatus, useFeed } from '@/lib/queries';
import type { FeedVideo } from '@/lib/types';

const TRENDING = ['corgi', 'zoomies', 'puppies', 'fetch', 'pug', 'dogtricks', 'snowdog', 'goodboy'];

const AI_TOOLS: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; href?: Href; badge?: string }[] = [
  { icon: 'scan', title: 'Breed Scanner', sub: 'Snap a dog, AI names the breed', href: '/breed-scanner' },
  { icon: 'chatbubbles', title: 'PawPal AI', sub: 'Training & care assistant', href: '/pawpal' },
  { icon: 'chatbubble-ellipses', title: 'Dog Thoughts', sub: 'AI bubbles on every video', badge: 'LIVE' },
  { icon: 'search', title: 'Lost & Found', sub: 'Dog face matching', badge: 'SOON' },
];

function useDebounced<T>(value: T, ms = 450) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function DiscoverScreen() {
  const { width } = useWindowDimensions();
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const search = useAiSearch(query);
  const ai = useAiStatus();
  const feed = useFeed('for-you');
  const trending = feed.data?.pages.flatMap((p) => p.items) ?? [];
  const col = (width - 36 - 8) / 2;

  // Slowly rotating gradient border on the AI search bar
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.set(withRepeat(withTiming(360, { duration: 6000, easing: Easing.linear }), -1));
  }, [spin]);
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  const searching = query.length > 1;
  const videos = searching ? search.data?.items ?? [] : trending;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: TAB_BAR_HEIGHT + 60 }} keyboardShouldPersistTaps="handled">
        <Animated.Text entering={FadeInDown} style={styles.h1}>
          Discover
        </Animated.Text>

        <View style={styles.searchOuter}>
          <Animated.View style={[styles.spinner, spinStyle]}>
            <LinearGradient colors={[C.ai, C.ai2, C.primary2, C.ai]} style={StyleSheet.absoluteFill} />
          </Animated.View>
          <View style={styles.search}>
            <Ionicons name="sparkles" size={18} color={C.ai2} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Ask AI: puppy playing in snow…"
              placeholderTextColor={C.textMute}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {search.isFetching ? (
              <ActivityIndicator color={C.ai2} />
            ) : q ? (
              <Pressable onPress={() => setQ('')} hitSlop={10}>
                <Ionicons name="close-circle" size={18} color={C.textMute} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {!searching && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {TRENDING.map((t, i) => (
                <Animated.View key={t} entering={FadeInRight.delay(i * 50).springify()}>
                  <PressableScale style={styles.tag} onPress={() => setQ(t)}>
                    <Text style={styles.tagText}>#{t}</Text>
                  </PressableScale>
                </Animated.View>
              ))}
            </ScrollView>

            <View style={styles.rowBetween}>
              <Text style={styles.h2}>AI Studio</Text>
              <View style={[styles.aiPill, { backgroundColor: ai.data?.enabled ? 'rgba(47,214,123,0.15)' : C.surfaceHi }]}>
                <View style={[styles.aiDot, { backgroundColor: ai.data?.enabled ? C.success : C.textMute }]} />
                <Text style={styles.aiPillText}>{ai.data?.enabled ? 'AI online' : 'AI setting up'}</Text>
              </View>
            </View>
            <View style={styles.tools}>
              {AI_TOOLS.map((t, i) => (
                <Animated.View key={t.title} entering={FadeInDown.delay(80 + i * 60).springify()} style={styles.toolWrap}>
                  <PressableScale
                    onPress={() =>
                      t.href ? router.push(t.href) : Alert.alert(t.title, t.badge === 'LIVE' ? 'Watch the feed — our AI adds a thought bubble to every dog video 🐶' : 'Coming soon!')
                    }>
                    <LinearGradient colors={i % 2 ? G.ai : G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tool}>
                      <Ionicons name={t.icon} size={26} color="#fff" />
                      <Text style={styles.toolTitle}>{t.title}</Text>
                      <Text style={styles.toolSub}>{t.sub}</Text>
                      {t.badge && (
                        <View style={styles.soon}>
                          <Text style={styles.soonText}>{t.badge}</Text>
                        </View>
                      )}
                    </LinearGradient>
                  </PressableScale>
                </Animated.View>
              ))}
            </View>
          </>
        )}

        <View style={styles.rowBetween}>
          <Text style={styles.h2}>{searching ? `Results for “${query}”` : 'Trending pups'}</Text>
          {searching && search.data && (
            <Text style={styles.mode}>{search.data.mode === 'ai' ? '✨ AI visual search' : 'Text match'}</Text>
          )}
        </View>
        {searching && !search.isFetching && videos.length === 0 && (
          <Text style={styles.empty}>No pups found for that. Try “corgi” or “puppies” 🐾</Text>
        )}
        <View style={styles.grid}>
          {videos.map((v, i) => (
            <Tile key={v.id} v={v} i={i} w={col} />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Tile({ v, i, w }: { v: FeedVideo; i: number; w: number }) {
  return (
    <Animated.View entering={FadeIn.delay(Math.min(i, 10) * 50)} style={{ width: w, height: w * (i % 3 === 0 ? 1.6 : 1.25), borderRadius: 16, overflow: 'hidden', backgroundColor: C.surface }}>
      <Image source={v.thumbnailUrl} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <LinearGradient colors={G.scrimBottom} style={styles.gridScrim} />
      {v.breeds[0] && (
        <View style={styles.breedChip}>
          <Ionicons name="sparkles" size={9} color="#fff" />
          <Text style={styles.breedText}>{v.breeds[0]}</Text>
        </View>
      )}
      <View style={styles.gridMeta}>
        <Text style={styles.gridHandle}>@{v.author.handle}</Text>
        <View style={styles.likes}>
          <Ionicons name="heart" size={11} color="#fff" />
          <Text style={styles.gridHandle}>{compact(v.stats.likes)}</Text>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  h1: { color: C.text, fontSize: 28, fontWeight: '900' },
  h2: { color: C.text, fontSize: 18, fontWeight: '800', flexShrink: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  searchOuter: { borderRadius: 18, padding: 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  spinner: { position: 'absolute', width: 600, height: 600 },
  search: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.surface, borderRadius: 16, paddingHorizontal: 14 },
  searchInput: { flex: 1, color: C.text, paddingVertical: 14, fontSize: 15 },
  tag: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  tagText: { color: C.text, fontWeight: '600' },
  aiPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  aiDot: { width: 7, height: 7, borderRadius: 4 },
  aiPillText: { color: C.textDim, fontSize: 12, fontWeight: '700' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  toolWrap: { width: '48%', flexGrow: 1 },
  tool: { borderRadius: 20, padding: 16, height: 130, justifyContent: 'flex-end', gap: 2 },
  toolTitle: { color: '#fff', fontWeight: '900', fontSize: 16, marginTop: 'auto' },
  toolSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  soon: { position: 'absolute', top: 12, right: 12, backgroundColor: 'rgba(0,0,0,0.25)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  soonText: { color: '#fff', fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  mode: { color: C.ai2, fontSize: 12, fontWeight: '700' },
  empty: { color: C.textMute },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridScrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 70 },
  gridMeta: { position: 'absolute', left: 10, right: 10, bottom: 8, flexDirection: 'row', justifyContent: 'space-between' },
  gridHandle: { color: '#fff', fontWeight: '700', fontSize: 12 },
  likes: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  breedChip: { position: 'absolute', top: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(139,124,255,0.75)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
  breedText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
