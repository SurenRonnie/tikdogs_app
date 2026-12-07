import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/constants/theme';
import { apiError, useBlockUser, useReport } from '@/lib/queries';
import type { FeedVideo } from '@/lib/types';

const REASONS: { key: string; label: string }[] = [
  { key: 'animal_cruelty', label: 'Animal cruelty or harm' },
  { key: 'not_a_dog', label: 'Not a dog video' },
  { key: 'spam', label: 'Spam or scam' },
  { key: 'abuse', label: 'Harassment or hate' },
  { key: 'violence', label: 'Violence' },
  { key: 'nudity', label: 'Nudity or sexual content' },
  { key: 'other', label: 'Something else' },
];

type Step = 'menu' | 'reasons' | 'done';

/** "…" sheet on a video: report, block creator (Google Play UGC requirements) */
export function MoreSheet({ video, onClose }: { video: FeedVideo | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('menu');
  const [msg, setMsg] = useState('');
  const report = useReport();
  const block = useBlockUser();

  const close = () => {
    setStep('menu');
    setMsg('');
    onClose();
  };

  const doReport = async (reason: string) => {
    if (!video) return;
    try {
      await report.mutateAsync({ videoId: video.id, reason });
      setMsg('Thanks for keeping TikDogs safe. Our team will review this video.');
    } catch (e) {
      setMsg(apiError(e));
    }
    setStep('done');
  };

  const doBlock = async () => {
    if (!video) return;
    try {
      await block.mutateAsync(video.author.id);
      setMsg(`You blocked @${video.author.handle}. You won't see their videos anymore.`);
    } catch (e) {
      setMsg(apiError(e));
    }
    setStep('done');
  };

  return (
    <Modal visible={!!video} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.grabber} />
        {step === 'menu' && (
          <Animated.View entering={FadeIn}>
            <SheetRow icon="flag" label="Report video" onPress={() => setStep('reasons')} danger />
            <SheetRow icon="ban" label={`Block @${video?.author.handle ?? ''}`} onPress={doBlock} danger />
            <SheetRow icon="close" label="Cancel" onPress={close} />
          </Animated.View>
        )}
        {step === 'reasons' && (
          <Animated.View entering={FadeInDown.springify()}>
            <Text style={styles.title}>Why are you reporting this?</Text>
            {REASONS.map((r) => (
              <SheetRow key={r.key} label={r.label} onPress={() => doReport(r.key)} />
            ))}
          </Animated.View>
        )}
        {step === 'done' && (
          <Animated.View entering={FadeInDown.springify()} style={styles.done}>
            <Ionicons name="shield-checkmark" size={42} color={C.success} />
            <Text style={styles.doneText}>{msg}</Text>
            <SheetRow label="Close" onPress={close} />
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

export function SheetRow({ icon, label, onPress, danger }: { icon?: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: C.surfaceHi }]}>
      {icon && <Ionicons name={icon} size={20} color={danger ? C.like : C.text} />}
      <Text style={[styles.rowText, danger && { color: C.like }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 12 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginVertical: 10 },
  title: { color: C.text, fontWeight: '800', fontSize: 16, padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 15, borderRadius: 14 },
  rowText: { color: C.text, fontSize: 16, fontWeight: '600' },
  done: { alignItems: 'center', gap: 10, paddingTop: 10 },
  doneText: { color: C.textDim, textAlign: 'center', paddingHorizontal: 20 },
});
