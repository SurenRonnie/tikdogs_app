import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G } from '@/constants/theme';
import { api } from '@/lib/api';
import { apiError } from '@/lib/queries';

interface Msg {
  id: number;
  role: 'user' | 'assistant';
  content: string;
}

const SUGGESTIONS = [
  'How do I stop my puppy biting?',
  'Can dogs eat mango?',
  'Best tricks to teach a Labrador',
  'How often should I bathe my dog?',
];

/** PawPal: AI dog-care assistant (NVIDIA text model on the server) */
export default function PawPal() {
  const [msgs, setMsgs] = useState<Msg[]>([
    { id: 0, role: 'assistant', content: "Woof! I'm PawPal 🐶 Ask me anything about training, food, grooming or breeds." },
  ]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef<FlatList<Msg>>(null);

  const send = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    const next = [...msgs, { id: Date.now(), role: 'user' as const, content: t }];
    setMsgs(next);
    setText('');
    setBusy(true);
    try {
      const { data } = await api.post<{ reply: string }>(
        '/ai/pawpal',
        { messages: next.filter((m) => m.id !== 0).map(({ role, content }) => ({ role, content })) },
        { timeout: 60_000 }
      );
      setMsgs((m) => [...m, { id: Date.now() + 1, role: 'assistant', content: data.reply }]);
    } catch (e) {
      setMsgs((m) => [...m, { id: Date.now() + 1, role: 'assistant', content: apiError(e) }]);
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
        <LinearGradient colors={G.ai} style={styles.botAvatar}>
          <Ionicons name="paw" size={18} color="#fff" />
        </LinearGradient>
        <View>
          <Text style={styles.title}>PawPal AI</Text>
          <Text style={styles.sub}>Dog care assistant · not a vet</Text>
        </View>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <FlatList
          ref={list}
          data={msgs}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ padding: 16, gap: 10 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          renderItem={({ item }) => (
            <Animated.View
              entering={(item.role === 'user' ? FadeInUp : FadeInDown).springify().damping(15)}
              style={[styles.bubble, item.role === 'user' ? styles.mine : styles.theirs]}>
              {item.role === 'user' ? (
                <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.mineInner}>
                  <Text style={styles.mineText}>{item.content}</Text>
                </LinearGradient>
              ) : (
                <Text style={styles.theirText}>{item.content}</Text>
              )}
            </Animated.View>
          )}
          ListFooterComponent={
            <>
              {busy && <Typing />}
              {msgs.length === 1 && (
                <View style={styles.suggest}>
                  {SUGGESTIONS.map((s, i) => (
                    <Animated.View key={s} entering={FadeInDown.delay(150 + i * 70)}>
                      <PressableScale style={styles.chip} onPress={() => send(s)}>
                        <Text style={styles.chipText}>{s}</Text>
                      </PressableScale>
                    </Animated.View>
                  ))}
                </View>
              )}
            </>
          }
        />
        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Ask PawPal…"
            placeholderTextColor={C.textMute}
            style={styles.input}
            onSubmitEditing={() => send(text)}
            returnKeyType="send"
            maxLength={1000}
          />
          <PressableScale onPress={() => send(text)} disabled={!text.trim() || busy}>
            <LinearGradient colors={G.ai} style={[styles.send, (!text.trim() || busy) && { opacity: 0.4 }]}>
              <Ionicons name="arrow-up" size={20} color="#fff" />
            </LinearGradient>
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Dot({ delay }: { delay: number }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(withDelay(delay, withRepeat(withSequence(withTiming(-5, { duration: 280 }), withTiming(0, { duration: 280 })), -1)));
  }, [y, delay]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View style={[styles.dot, style]} />;
}

function Typing() {
  return (
    <View style={[styles.bubble, styles.theirs, styles.typing]}>
      <Dot delay={0} />
      <Dot delay={120} />
      <Dot delay={240} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  botAvatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.text, fontWeight: '900', fontSize: 17 },
  sub: { color: C.textMute, fontSize: 12 },
  bubble: { maxWidth: '82%' },
  mine: { alignSelf: 'flex-end' },
  mineInner: { borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  mineText: { color: '#fff', fontSize: 15 },
  theirs: { alignSelf: 'flex-start', backgroundColor: C.surface, borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  theirText: { color: C.text, fontSize: 15, lineHeight: 21 },
  typing: { flexDirection: 'row', gap: 5, paddingVertical: 14, marginTop: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.textDim },
  suggest: { gap: 8, marginTop: 14 },
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderColor: C.ai, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },
  chipText: { color: C.text, fontWeight: '600' },
  inputRow: { flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderTopWidth: 1, borderTopColor: C.border },
  input: { flex: 1, backgroundColor: C.surface, color: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 11 },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});
