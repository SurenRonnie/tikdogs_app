import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G } from '@/constants/theme';
import { api } from '@/lib/api';
import { apiError } from '@/lib/queries';

interface BreedResult {
  isDog: boolean;
  breed: string;
  confidence: number;
  traits: string[];
  funFact: string;
}

/** Breed Scanner: snap or pick a photo → vision model names the breed */
export default function BreedScanner() {
  const [uri, setUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BreedResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scan = async (camera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, allowsEditing: true, aspect: [1, 1] };
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setUri(a.uri);
    setResult(null);
    setError(null);
    setBusy(true);
    const form = new FormData();
    form.append('image', { uri: a.uri, name: 'dog.jpg', type: a.mimeType ?? 'image/jpeg' } as unknown as Blob);
    try {
      const { data } = await api.post<BreedResult>('/ai/breed', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 });
      setResult(data);
    } catch (e) {
      setError(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Ionicons name="chevron-back" size={26} color="#fff" />
        </Pressable>
        <Text style={styles.title}>Breed Scanner</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 18 }}>
        <View style={styles.frame}>
          {uri ? (
            <Animated.View entering={ZoomIn.springify().damping(14)} style={StyleSheet.absoluteFill}>
              <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" />
            </Animated.View>
          ) : (
            <View style={styles.placeholder}>
              <Ionicons name="scan" size={64} color={C.textMute} />
              <Text style={styles.placeholderText}>Show me a dog 🐕</Text>
            </View>
          )}
          {busy && <ScanLine />}
          <Corners />
        </View>

        <View style={styles.row}>
          <PressableScale style={{ flex: 1 }} onPress={() => scan(true)} disabled={busy}>
            <LinearGradient colors={G.brand} style={styles.btn}>
              <Ionicons name="camera" size={18} color="#fff" />
              <Text style={styles.btnText}>Camera</Text>
            </LinearGradient>
          </PressableScale>
          <PressableScale style={{ flex: 1 }} onPress={() => scan(false)} disabled={busy}>
            <LinearGradient colors={G.ai} style={styles.btn}>
              <Ionicons name="images" size={18} color="#fff" />
              <Text style={styles.btnText}>Gallery</Text>
            </LinearGradient>
          </PressableScale>
        </View>

        {busy && (
          <Animated.Text entering={FadeIn} style={styles.status}>
            Sniffing out the breed…
          </Animated.Text>
        )}
        {error && <Text style={styles.error}>{error}</Text>}
        {result && (
          <Animated.View entering={FadeInDown.springify().damping(14)} style={styles.card}>
            {result.isDog ? (
              <>
                <Text style={styles.breed}>{result.breed}</Text>
                <ConfidenceBar value={result.confidence} />
                <View style={styles.traits}>
                  {result.traits?.map((t, i) => (
                    <Animated.View key={t} entering={ZoomIn.delay(200 + i * 90)} style={styles.trait}>
                      <Text style={styles.traitText}>{t}</Text>
                    </Animated.View>
                  ))}
                </View>
                <View style={styles.fact}>
                  <Ionicons name="bulb" size={16} color={C.points} />
                  <Text style={styles.factText}>{result.funFact}</Text>
                </View>
              </>
            ) : (
              <Text style={styles.noDog}>Hmm, I don&apos;t see a dog here 🤔 Try another photo!</Text>
            )}
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ScanLine() {
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [y]);
  const style = useAnimatedStyle(() => ({ top: `${y.value * 96}%` }));
  return (
    <Animated.View style={[styles.scan, style]}>
      <LinearGradient colors={['transparent', C.ai2, 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
    </Animated.View>
  );
}

function Corners() {
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as const).map((k) => (
        <View key={k} style={[styles.corner, styles[k]]} />
      ))}
    </>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const w = useSharedValue(0);
  useEffect(() => {
    w.set(withTiming(Math.max(0, Math.min(1, value)), { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [w, value]);
  const style = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View>
      <View style={styles.barTrack}>
        <Animated.View style={[styles.barFill, style]}>
          <LinearGradient colors={G.ai} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
      <Text style={styles.conf}>{Math.round(value * 100)}% match</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  title: { color: C.text, fontWeight: '900', fontSize: 20 },
  frame: { aspectRatio: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: C.surface },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  placeholderText: { color: C.textMute },
  scan: { position: 'absolute', left: 0, right: 0, height: 4 },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: '#fff' },
  tl: { top: 14, left: 14, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  tr: { top: 14, right: 14, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  bl: { bottom: 14, left: 14, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 },
  br: { bottom: 14, right: 14, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 },
  row: { flexDirection: 'row', gap: 12 },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 15, borderRadius: 16 },
  btnText: { color: '#fff', fontWeight: '800' },
  status: { color: C.ai2, textAlign: 'center', fontWeight: '700' },
  error: { color: C.like, textAlign: 'center' },
  card: { backgroundColor: C.surface, borderRadius: 24, padding: 20, gap: 12 },
  breed: { color: C.text, fontSize: 28, fontWeight: '900' },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: C.surfaceHi, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, overflow: 'hidden' },
  conf: { color: C.textMute, fontSize: 12, marginTop: 4 },
  traits: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trait: { backgroundColor: C.surfaceHi, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  traitText: { color: C.text, fontWeight: '600', textTransform: 'capitalize' },
  fact: { flexDirection: 'row', gap: 8, backgroundColor: 'rgba(255,200,61,0.1)', padding: 12, borderRadius: 14 },
  factText: { color: C.textDim, flex: 1, lineHeight: 20 },
  noDog: { color: C.textDim, textAlign: 'center', fontSize: 16 },
});
