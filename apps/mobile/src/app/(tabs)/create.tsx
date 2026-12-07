import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  ZoomIn,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G, TAB_BAR_HEIGHT } from '@/constants/theme';
import { api } from '@/lib/api';

type Stage = 'idle' | 'uploading' | 'ai' | 'processing' | 'live' | 'rejected' | 'error';

const STEPS: { key: Stage; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'uploading', label: 'Uploading', icon: 'cloud-upload' },
  { key: 'ai', label: 'AI dog check', icon: 'sparkles' },
  { key: 'processing', label: 'HD processing', icon: 'film' },
  { key: 'live', label: 'Live!', icon: 'paw' },
];

export default function CreateScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [caption, setCaption] = useState('');
  const [stage, setStage] = useState<Stage>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const progress = useSharedValue(0);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const player = useVideoPlayer(asset?.uri ?? null, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });

  useEffect(() => () => {
    if (poll.current) clearInterval(poll.current);
  }, []);

  const pick = async (fromCamera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: 60, quality: 1 };
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setMessage('Camera permission is needed to record.');
    }
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled && res.assets[0]) {
      setAsset(res.assets[0]);
      setStage('idle');
      setMessage(null);
    }
  };

  const upload = async () => {
    if (!asset) return;
    setStage('uploading');
    progress.set(0);
    const form = new FormData();
    form.append('video', {
      uri: asset.uri,
      name: asset.fileName ?? 'dog.mp4',
      type: asset.mimeType ?? 'video/mp4',
    } as unknown as Blob);
    form.append('caption', caption);
    try {
      const { data } = await api.post<{ id: string }>('/videos', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 10 * 60_000,
        onUploadProgress: (e) => {
          if (e.total) progress.set(withTiming(e.loaded / e.total, { duration: 200 }));
        },
      });
      setStage('ai');
      watch(data.id);
    } catch {
      setStage('error');
      setMessage('Upload failed. Check your connection and try again.');
    }
  };

  const watch = (id: string) => {
    let n = 0;
    poll.current = setInterval(async () => {
      n++;
      if (n === 2) setStage('processing');
      try {
        const { data } = await api.get(`/videos/${id}`);
        if (data.status === 'ready') {
          clearInterval(poll.current!);
          setStage('live');
          qc.invalidateQueries({ queryKey: ['feed'] });
          setTimeout(() => {
            setAsset(null);
            setCaption('');
            setStage('idle');
            router.navigate('/');
          }, 1600);
        } else if (data.status === 'rejected' || data.status === 'failed') {
          clearInterval(poll.current!);
          setStage(data.status === 'rejected' ? 'rejected' : 'error');
          setMessage(
            data.rejectReason === 'no_dog_detected'
              ? "Our AI couldn't spot a dog in this video 🐾 TikDogs is dogs-only!"
              : 'This video could not be published.'
          );
        }
      } catch {}
    }, 2000);
  };

  const busy = stage === 'uploading' || stage === 'ai' || stage === 'processing';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_HEIGHT + 60 }]} keyboardShouldPersistTaps="handled">
          <Animated.Text entering={FadeInDown} style={styles.h1}>
            New Video
          </Animated.Text>

          {!asset ? (
            <Animated.View entering={FadeInDown.delay(80).springify()} style={styles.pickRow}>
              <PickCard icon="videocam" title="Record" sub="Up to 60s" colors={G.brand} onPress={() => pick(true)} />
              <PickCard icon="images" title="Gallery" sub="Pick a clip" colors={G.ai} onPress={() => pick(false)} />
            </Animated.View>
          ) : (
            <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.previewWrap}>
              <VideoView player={player} style={styles.preview} contentFit="cover" nativeControls={false} />
              {!busy && stage !== 'live' && (
                <PressableScale style={styles.swap} onPress={() => setAsset(null)}>
                  <Ionicons name="close" size={18} color="#fff" />
                </PressableScale>
              )}
            </Animated.View>
          )}

          {asset && stage === 'idle' && (
            <Animated.View entering={FadeInDown.delay(120)} style={{ gap: 12 }}>
              <TextInput
                value={caption}
                onChangeText={setCaption}
                placeholder="Say something about your pup… #goodboy"
                placeholderTextColor={C.textMute}
                multiline
                maxLength={2200}
                style={styles.caption}
              />
              <View style={styles.aiHint}>
                <Ionicons name="sparkles" size={14} color={C.ai2} />
                <Text style={styles.aiHintText}>AI will check for dogs, tag the breed and suggest hashtags</Text>
              </View>
              <PressableScale onPress={upload}>
                <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.cta}>
                  <Ionicons name="paper-plane" size={18} color="#fff" />
                  <Text style={styles.ctaText}>Post</Text>
                </LinearGradient>
              </PressableScale>
            </Animated.View>
          )}

          {stage !== 'idle' && <PipelineSteps stage={stage} progress={progress} />}
          {message && (
            <Animated.Text entering={FadeIn} style={styles.message}>
              {message}
            </Animated.Text>
          )}
          {(stage === 'error' || stage === 'rejected') && (
            <PressableScale onPress={() => { setStage('idle'); setMessage(null); }} style={styles.retry}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>Try again</Text>
            </PressableScale>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PickCard({ icon, title, sub, colors, onPress }: { icon: any; title: string; sub: string; colors: readonly [string, string]; onPress: () => void }) {
  return (
    <PressableScale style={{ flex: 1 }} onPress={onPress}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.pickCard}>
        <View style={styles.pickIcon}>
          <Ionicons name={icon} size={30} color="#fff" />
        </View>
        <Text style={styles.pickTitle}>{title}</Text>
        <Text style={styles.pickSub}>{sub}</Text>
      </LinearGradient>
    </PressableScale>
  );
}

/** Animated pipeline tracker: each step lights up and a gradient bar fills */
function PipelineSteps({ stage, progress }: { stage: Stage; progress: SharedValue<number> }) {
  const order = STEPS.map((s) => s.key);
  const cur = stage === 'rejected' ? 1 : stage === 'error' ? -1 : order.indexOf(stage);
  const fill = useSharedValue(0);
  useEffect(() => {
    fill.set(withSpring(Math.max(0, cur) / (STEPS.length - 1), { damping: 18 }));
  }, [cur]);
  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  const upStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <Animated.View entering={FadeInDown.springify()} style={styles.steps}>
      <View style={styles.stepTrack}>
        <Animated.View style={[styles.stepFill, fillStyle]}>
          <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
      </View>
      <View style={styles.stepRow}>
        {STEPS.map((s, i) => {
          const done = i < cur || stage === 'live';
          const on = i === cur;
          const bad = stage === 'rejected' && i === 1;
          return (
            <View key={s.key} style={styles.step}>
              <View style={[styles.stepDot, (done || on) && { backgroundColor: C.primary }, bad && { backgroundColor: C.like }]}>
                <Ionicons name={bad ? 'close' : done ? 'checkmark' : s.icon} size={16} color="#fff" />
              </View>
              <Text style={[styles.stepLabel, (done || on) && { color: '#fff' }]}>{s.label}</Text>
            </View>
          );
        })}
      </View>
      {stage === 'uploading' && (
        <View style={styles.upTrack}>
          <Animated.View style={[styles.upFill, upStyle]} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 18, gap: 18 },
  h1: { color: C.text, fontSize: 28, fontWeight: '900' },
  pickRow: { flexDirection: 'row', gap: 12 },
  pickCard: { borderRadius: 24, padding: 18, height: 190, justifyContent: 'flex-end' },
  pickIcon: { position: 'absolute', top: 18, left: 18, width: 54, height: 54, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  pickTitle: { color: '#fff', fontSize: 22, fontWeight: '900' },
  pickSub: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  previewWrap: { alignSelf: 'center', width: '62%', aspectRatio: 9 / 16, borderRadius: 24, overflow: 'hidden', backgroundColor: '#000' },
  preview: { flex: 1 },
  swap: { position: 'absolute', top: 10, right: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  caption: { backgroundColor: C.surface, color: C.text, borderRadius: 16, padding: 16, minHeight: 90, fontSize: 15, textAlignVertical: 'top', borderWidth: 1, borderColor: C.border },
  aiHint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aiHintText: { color: C.textMute, fontSize: 12, flex: 1 },
  cta: { flexDirection: 'row', gap: 8, borderRadius: 16, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 17 },
  steps: { backgroundColor: C.surface, borderRadius: 20, padding: 18, gap: 14 },
  stepTrack: { position: 'absolute', top: 34, left: 40, right: 40, height: 3, backgroundColor: C.surfaceHi, borderRadius: 2 },
  stepFill: { height: '100%', borderRadius: 2, overflow: 'hidden' },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between' },
  step: { alignItems: 'center', gap: 6, width: 72 },
  stepDot: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.surfaceHi, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { color: C.textMute, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  upTrack: { height: 6, borderRadius: 3, backgroundColor: C.surfaceHi, overflow: 'hidden' },
  upFill: { height: '100%', backgroundColor: C.primary, borderRadius: 3 },
  message: { color: C.textDim, textAlign: 'center', fontSize: 15 },
  retry: { alignSelf: 'center', backgroundColor: C.surfaceHi, paddingHorizontal: 22, paddingVertical: 10, borderRadius: 999 },
});
