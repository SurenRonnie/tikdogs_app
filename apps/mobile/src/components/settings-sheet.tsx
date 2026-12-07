import * as WebBrowser from 'expo-web-browser';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetRow } from '@/components/feed/more-sheet';
import { C } from '@/constants/theme';
import { API_URL } from '@/lib/api';

/**
 * Profile settings. A bottom sheet rather than Alert.alert: Android alerts show at most 3 buttons,
 * which would hide "Delete account" (required by Google Play and the App Store).
 */
export function SettingsSheet({
  visible,
  onClose,
  onLogout,
  onDelete,
}: {
  visible: boolean;
  onClose: () => void;
  onLogout: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const open = (page: string) => {
    onClose();
    WebBrowser.openBrowserAsync(`${API_URL}/legal/${page}`);
  };
  const then = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={styles.grabber} />
        <SheetRow icon="document-text-outline" label="Terms of Use" onPress={() => open('terms')} />
        <SheetRow icon="shield-checkmark-outline" label="Privacy Policy" onPress={() => open('privacy')} />
        <SheetRow icon="log-out-outline" label="Log out" onPress={then(onLogout)} />
        <SheetRow icon="trash-outline" label="Delete account" onPress={then(onDelete)} danger />
        <SheetRow icon="close" label="Close" onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 12 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginVertical: 10 },
});
