import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { SettingsSheet } from '@/components/settings-sheet';
import { C, G, TAB_BAR_HEIGHT } from '@/constants/theme';
import { api, API_URL, compact } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';
import { apiError, useMe } from '@/lib/queries';
import type { FeedVideo } from '@/lib/types';

export default function ProfileScreen() {
  const { width } = useWindowDimensions();
  const qc = useQueryClient();
  const setToken = useAuth((s) => s.setToken);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const me = useMe();
  const profile = useQuery({
    queryKey: ['profile', me.data?.handle],
    enabled: !!me.data?.handle,
    queryFn: async () => (await api.get<{ videos: FeedVideo[] }>(`/users/${me.data!.handle}`)).data,
  });
  const tile = (width - 4) / 3;

  const logout = async () => {
    await setToken(null);
    qc.clear();
  };

  // Google Play requires in-app account deletion
  const confirmDelete = () =>
    Alert.alert(
      'Delete account?',
      'This permanently deletes your profile, dogs, videos, likes and comments. Unredeemed Paw Points are lost. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete forever',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete('/auth/me');
              await logout();
            } catch (e) {
              Alert.alert('Could not delete account', apiError(e));
            }
          },
        },
      ]
    );

  const openSettings = () => setSettingsOpen(true);

  const header = me.data && (
    <View style={styles.header}>
      <Animated.View entering={ZoomIn.springify().damping(12)}>
        <LinearGradient colors={G.brand} style={styles.ring}>
          <View style={styles.avatar}>
            {me.data.avatarUrl ? <Image source={me.data.avatarUrl} style={StyleSheet.absoluteFill} /> : <Ionicons name="paw" size={40} color={C.primary} />}
          </View>
        </LinearGradient>
      </Animated.View>
      <Animated.Text entering={FadeInDown.delay(80)} style={styles.name}>
        {me.data.displayName}
      </Animated.Text>
      <Text style={styles.handle}>@{me.data.handle}</Text>

      <Animated.View entering={FadeInDown.delay(140)} style={styles.stats}>
        <Stat n={me.data.counts.following} label="Following" />
        <Stat n={me.data.counts.followers} label="Followers" />
        <Stat n={me.data.counts.likes} label="Likes" />
        <Stat n={me.data.pointsBalance} label="Paw Pts" gold />
      </Animated.View>

      <View style={styles.actions}>
        <PressableScale style={styles.btn} onPress={() => router.push('/pawpal')}>
          <Ionicons name="sparkles" size={16} color={C.ai2} />
          <Text style={styles.btnText}>Ask PawPal</Text>
        </PressableScale>
        <PressableScale style={styles.btn} onPress={() => router.push('/breed-scanner')}>
          <Ionicons name="scan" size={16} color="#fff" />
          <Text style={styles.btnText}>Breed scan</Text>
        </PressableScale>
        <PressableScale style={styles.iconBtn} onPress={openSettings}>
          <Ionicons name="settings-outline" size={18} color="#fff" />
        </PressableScale>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <FlatList
        data={profile.data?.videos ?? []}
        keyExtractor={(v) => v.id}
        numColumns={3}
        ListHeaderComponent={header || undefined}
        columnWrapperStyle={{ gap: 2 }}
        contentContainerStyle={{ gap: 2, paddingBottom: TAB_BAR_HEIGHT + 60 }}
        ListEmptyComponent={
          profile.isLoading ? undefined : (
            <Animated.View entering={FadeIn} style={styles.empty}>
              <Ionicons name="videocam-outline" size={40} color={C.textMute} />
              <Text style={styles.emptyText}>Your dog&apos;s first video goes here</Text>
            </Animated.View>
          )
        }
        renderItem={({ item, index }) => (
          <Animated.View entering={FadeIn.delay(Math.min(index, 12) * 30)} style={{ width: tile, height: tile * 1.4 }}>
            <Image source={item.thumbnailUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={styles.views}>
              <Ionicons name="play" size={11} color="#fff" />
              <Text style={styles.viewsText}>{compact(item.stats.views)}</Text>
            </View>
          </Animated.View>
        )}
      />
      <SettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} onLogout={logout} onDelete={confirmDelete} />
    </SafeAreaView>
  );
}

function Stat({ n, label, gold }: { n: number; label: string; gold?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statN, gold && { color: C.points }]}>{compact(n)}</Text>
      <Text style={styles.statL}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { alignItems: 'center', paddingTop: 20, paddingBottom: 18, gap: 4 },
  ring: { width: 104, height: 104, borderRadius: 52, padding: 3 },
  avatar: { flex: 1, borderRadius: 50, backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  name: { color: C.text, fontSize: 22, fontWeight: '900', marginTop: 10 },
  handle: { color: C.textMute },
  stats: { flexDirection: 'row', gap: 22, marginTop: 14 },
  stat: { alignItems: 'center' },
  statN: { color: C.text, fontSize: 18, fontWeight: '900' },
  statL: { color: C.textMute, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 16 },
  btn: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: C.surfaceHi, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  btnText: { color: '#fff', fontWeight: '700' },
  iconBtn: { backgroundColor: C.surfaceHi, padding: 10, borderRadius: 12 },
  empty: { alignItems: 'center', padding: 40, gap: 10 },
  emptyText: { color: C.textMute },
  views: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 3 },
  viewsText: { color: '#fff', fontSize: 12, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 },
});
