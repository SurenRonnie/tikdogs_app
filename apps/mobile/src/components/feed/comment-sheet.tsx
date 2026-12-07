import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G } from '@/constants/theme';
import { compact } from '@/lib/api';
import { apiError, useAddComment, useComments } from '@/lib/queries';

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export function CommentSheet({ videoId, onClose }: { videoId: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { data, isLoading } = useComments(videoId);
  const add = useAddComment(videoId ?? '');
  const [text, setText] = useState('');

  const send = () => {
    const t = text.trim();
    if (!t || !videoId) return;
    setText('');
    add.mutate(t, {
      onError: (e) => {
        setText(t);
        Alert.alert('Comment not posted', apiError(e));
      },
    });
  };

  return (
    <Modal visible={!!videoId} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheet}>
        <View style={styles.grabber} />
        <Text style={styles.title}>{data ? `${compact(data.length)} comments` : 'Comments'}</Text>

        {isLoading ? (
          <ActivityIndicator color={C.primary} style={{ marginTop: 30 }} />
        ) : (
          <FlatList
            data={data}
            keyExtractor={(c) => c._id}
            contentContainerStyle={{ paddingBottom: 12 }}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name="paw" size={36} color={C.textMute} />
                <Text style={styles.emptyText}>Be the first to bark something nice 🐾</Text>
              </View>
            }
            renderItem={({ item, index }) => (
              <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 40).springify()} style={styles.row}>
                <Image source={item.user.avatarUrl} style={styles.avatar} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>
                    {item.user.displayName} <Text style={styles.time}>· {timeAgo(item.createdAt)}</Text>
                  </Text>
                  <Text style={styles.body}>{item.text}</Text>
                </View>
              </Animated.View>
            )}
          />
        )}

        <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Add a comment…"
            placeholderTextColor={C.textMute}
            style={styles.input}
            maxLength={500}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <PressableScale onPress={send} disabled={!text.trim()}>
            <LinearGradient colors={G.brand} style={[styles.send, !text.trim() && { opacity: 0.4 }]}>
              <Ionicons name="arrow-up" size={20} color="#fff" />
            </LinearGradient>
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { height: '65%', backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginVertical: 10 },
  title: { color: C.text, textAlign: 'center', fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 10 },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.surfaceHi },
  name: { color: C.textDim, fontSize: 13, fontWeight: '600' },
  time: { color: C.textMute, fontWeight: '400' },
  body: { color: C.text, fontSize: 15, marginTop: 2 },
  empty: { alignItems: 'center', marginTop: 40, gap: 10 },
  emptyText: { color: C.textMute },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border },
  input: { flex: 1, backgroundColor: C.surfaceHi, color: C.text, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
