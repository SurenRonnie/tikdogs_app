import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeInRight,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G, TAB_BAR_HEIGHT } from '@/constants/theme';
import { api } from '@/lib/api';
import { useLedger, useRewards } from '@/lib/queries';

const REASON_LABEL: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  like_received: { label: 'Someone loved your video', icon: 'heart' },
  comment_received: { label: 'New comment on your video', icon: 'chatbubble' },
  share_received: { label: 'Your video was shared', icon: 'arrow-redo' },
  video_published: { label: 'Video published', icon: 'film' },
  daily_streak: { label: 'Daily streak bonus', icon: 'flame' },
  redemption: { label: 'Sent to tikdogs.com as TIKS', icon: 'swap-horizontal' },
  adjustment: { label: 'Adjustment', icon: 'construct' },
  reversal: { label: 'Reversed (suspicious activity)', icon: 'shield' },
  migration: { label: 'Imported from TikDogs MLM', icon: 'download' },
};

/** Counts up from the previous value — feels alive when points arrive */
function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const start = v;
    const t0 = Date.now();
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setV(Math.round(start + (target - start) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

export default function RewardsScreen() {
  const summary = useRewards();
  const ledger = useLedger();
  const balance = useCountUp(summary.data?.balance ?? 0);

  // Shimmer sweeping across the gold card
  const shimmer = useSharedValue(-1);
  useEffect(() => {
    shimmer.set(withRepeat(withSequence(withTiming(-1, { duration: 1500 }), withTiming(1.5, { duration: 1400, easing: Easing.inOut(Easing.quad) })), -1));
  }, []);
  const shimmerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shimmer.value * 300 }, { rotate: '20deg' }] }));

  const redeem = async () => {
    const s = summary.data;
    if (!s) return;
    if (!s.linkedToWebsite) {
      return Alert.alert('Link your tikdogs.com account', 'Connect your TikDogs website account to convert Paw Points into TIKS. (Linking flow coming next.)');
    }
    if (s.balance < s.minRedeem) return Alert.alert('Almost there!', `You need at least ${s.minRedeem} points to redeem.`);
    try {
      await api.post('/rewards/redeem', { points: s.balance });
      summary.refetch();
      ledger.refetch();
    } catch (e: any) {
      Alert.alert('Could not redeem', e?.response?.data?.error ?? 'Try again later');
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: TAB_BAR_HEIGHT + 60 }}
        refreshControl={
          <RefreshControl refreshing={summary.isRefetching} onRefresh={() => { summary.refetch(); ledger.refetch(); }} tintColor={C.points} />
        }>
        <Animated.Text entering={FadeInDown} style={styles.h1}>
          Paw Points
        </Animated.Text>

        <Animated.View entering={FadeInDown.delay(60).springify().damping(14)}>
          <LinearGradient colors={G.points} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
            <Animated.View style={[styles.shimmer, shimmerStyle]} pointerEvents="none" />
            <View style={styles.cardTop}>
              <Ionicons name="paw" size={22} color="#3a2500" />
              <Text style={styles.cardLabel}>Your balance</Text>
            </View>
            <Text style={styles.balance}>{balance.toLocaleString()}</Text>
            <View style={styles.cardFoot}>
              {!!summary.data?.held && (
                <View style={styles.pill}>
                  <Ionicons name="time" size={12} color="#3a2500" />
                  <Text style={styles.pillText}>{summary.data.held} under review</Text>
                </View>
              )}
              <View style={styles.pill}>
                <Text style={styles.pillText}>Daily cap {summary.data?.dailyCap ?? '—'}</Text>
              </View>
            </View>
            <PressableScale onPress={redeem} style={styles.redeem}>
              <Ionicons name="swap-horizontal" size={18} color="#fff" />
              <Text style={styles.redeemText}>Convert to TIKS on tikdogs.com</Text>
            </PressableScale>
          </LinearGradient>
        </Animated.View>

        <Text style={styles.h2}>How you earn</Text>
        <View style={styles.rules}>
          {Object.entries(summary.data?.rules ?? {}).map(([k, v], i) => (
            <Animated.View key={k} entering={FadeInRight.delay(100 + i * 70).springify()} style={styles.rule}>
              <Ionicons name={REASON_LABEL[k]?.icon ?? 'star'} size={18} color={C.points} />
              <Text style={styles.ruleVal}>+{v}</Text>
              <Text style={styles.ruleLabel}>{k.replace('_received', '').replace('_', ' ')}</Text>
            </Animated.View>
          ))}
        </View>

        <Text style={styles.h2}>Activity</Text>
        {(ledger.data ?? []).length === 0 && !ledger.isLoading && (
          <Text style={styles.empty}>Post a video — every like, comment and share earns you points 🐶</Text>
        )}
        {(ledger.data ?? []).map((e, i) => {
          const meta = REASON_LABEL[e.reason] ?? { label: e.reason, icon: 'star' as const };
          return (
            <Animated.View key={e._id} entering={FadeInDown.delay(Math.min(i, 10) * 45)} style={styles.row}>
              <View style={styles.rowIcon}>
                <Ionicons name={meta.icon} size={18} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>{meta.label}</Text>
                <Text style={styles.rowSub}>
                  {new Date(e.createdAt).toLocaleString()} {e.status === 'held' ? '· under review' : ''}
                </Text>
              </View>
              <Text style={[styles.delta, { color: e.delta >= 0 ? C.points : C.textDim }]}>
                {e.delta >= 0 ? '+' : ''}
                {e.delta}
              </Text>
            </Animated.View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  h1: { color: C.text, fontSize: 28, fontWeight: '900' },
  h2: { color: C.text, fontSize: 18, fontWeight: '800', marginTop: 6 },
  card: { borderRadius: 28, padding: 22, overflow: 'hidden', gap: 6 },
  shimmer: { position: 'absolute', top: -60, width: 70, height: 360, backgroundColor: 'rgba(255,255,255,0.28)' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardLabel: { color: '#3a2500', fontWeight: '700' },
  balance: { color: '#2a1a00', fontSize: 52, fontWeight: '900', letterSpacing: -1.5 },
  cardFoot: { flexDirection: 'row', gap: 8 },
  pill: { flexDirection: 'row', gap: 4, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.35)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { color: '#3a2500', fontSize: 12, fontWeight: '700' },
  redeem: { marginTop: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1a1206', paddingVertical: 14, borderRadius: 16 },
  redeemText: { color: '#fff', fontWeight: '800' },
  rules: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  rule: { width: '47%', flexGrow: 1, backgroundColor: C.surface, borderRadius: 18, padding: 14, gap: 4, borderWidth: 1, borderColor: C.border },
  ruleVal: { color: C.text, fontSize: 22, fontWeight: '900' },
  ruleLabel: { color: C.textMute, fontSize: 12, textTransform: 'capitalize' },
  empty: { color: C.textMute },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, padding: 12, borderRadius: 16 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.surfaceHi, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { color: C.text, fontWeight: '600' },
  rowSub: { color: C.textMute, fontSize: 11, marginTop: 2 },
  delta: { fontSize: 17, fontWeight: '900' },
});
