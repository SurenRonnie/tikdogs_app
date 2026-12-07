import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FeatureTicker, HeroOrbit } from '@/components/hero-orbit';
import { PressableScale } from '@/components/motion/pressable-scale';
import { C, G } from '@/constants/theme';
import { api, API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth-store';

/** Floating paw prints drifting in the background */
function FloatingPaw({ x, delay, size }: { x: number; delay: number; size: number }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(withRepeat(withSequence(withTiming(0, { duration: delay }), withTiming(1, { duration: 9000, easing: Easing.linear })), -1));
  }, [y, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.15 * Math.sin(y.value * Math.PI),
    transform: [{ translateY: 700 - y.value * 900 }, { rotate: `${y.value * 60 - 30}deg` }],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', left: `${x}%` }, style]}>
      <Ionicons name="paw" size={size} color={C.primary} />
    </Animated.View>
  );
}

const ERRORS: Record<string, string> = {
  invalid_phone: 'That phone number doesn’t look right. Include your country code.',
  too_many_attempts: 'Too many tries. Please wait a few minutes and try again.',
  wrong_code: 'That code isn’t right, or it expired. Try again.',
  account_suspended: 'This account is suspended for breaking our community rules.',
};
const errorText = (e: any) =>
  e?.response ? ERRORS[e.response.data?.error] ?? 'Something went wrong. Please try again.' : `Can’t reach the server (${API_URL}).`;

const RESEND_AFTER = 30;
const openLegal = (page: 'terms' | 'privacy') => WebBrowser.openBrowserAsync(`${API_URL}/legal/${page}`);

/**
 * Login with phone number + SMS code (OTP). The account is created on first login.
 * A "quick demo login" shortcut appears only when the server has ALLOW_DEV_LOGIN on (never in production).
 */
export default function SignIn() {
  const setToken = useAuth((s) => s.setToken);
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [cc, setCc] = useState('+91');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [devLogin, setDevLogin] = useState(false);

  const fullPhone = `${cc.trim().startsWith('+') ? cc.trim() : `+${cc.trim()}`}${phone.replace(/\D/g, '')}`;

  useEffect(() => {
    api
      .get('/auth/options')
      .then((r) => setDevLogin(!!r.data?.devLogin))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      await api.post('/auth/otp/start', { phone: fullPhone });
      setCode('');
      setStep('code');
      setResendIn(RESEND_AFTER);
    });

  const verify = () =>
    run(async () => {
      const { data } = await api.post('/auth/otp/verify', { phone: fullPhone, code, displayName: name.trim() || undefined });
      await setToken(data.token);
    });

  // Demo accounts (seeded data) log in with the bare number, e.g. 9000000000
  const demoLogin = () =>
    run(async () => {
      const { data } = await api.post('/auth/dev-login', { phone: phone.replace(/\D/g, ''), displayName: name.trim() || undefined });
      await setToken(data.token);
    });

  const phoneOk = phone.replace(/\D/g, '').length >= 6;
  const codeOk = /^\d{6}$/.test(code);

  return (
    <View style={styles.root}>
      {[8, 26, 47, 68, 85].map((x, i) => (
        <FloatingPaw key={x} x={x} delay={i * 1700} size={28 + (i % 3) * 14} />
      ))}
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.center}>
          <Animated.View entering={FadeInUp.springify().damping(14)} style={styles.brand}>
            <Text style={styles.title}>TikDogs</Text>
            <Text style={styles.sub}>Share your dog. Earn Paw Points. 🐶</Text>
          </Animated.View>

          <View style={styles.stage}>
            <HeroOrbit />
            <FeatureTicker />
          </View>

          <Animated.View entering={FadeInDown.delay(200).springify()} style={styles.form}>
            {step === 'phone' ? (
              <Animated.View key="phone" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                <View style={styles.row}>
                  <TextInput
                    value={cc}
                    onChangeText={(t) => setCc(t.replace(/[^\d+]/g, '').slice(0, 5))}
                    keyboardType="phone-pad"
                    style={[styles.input, styles.cc]}
                    accessibilityLabel="Country code"
                  />
                  <TextInput
                    placeholder="Phone number"
                    placeholderTextColor={C.textMute}
                    keyboardType="phone-pad"
                    textContentType="telephoneNumber"
                    autoComplete="tel"
                    value={phone}
                    onChangeText={setPhone}
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>
                {error && <Text style={styles.error}>{error}</Text>}
                <Cta label="Send code" onPress={sendCode} disabled={busy || !phoneOk} busy={busy} />
                {devLogin && (
                  <Pressable onPress={demoLogin} disabled={busy || !phoneOk} hitSlop={8}>
                    <Text style={styles.link}>Quick demo login (dev server only)</Text>
                  </Pressable>
                )}
              </Animated.View>
            ) : (
              <Animated.View key="code" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                <Text style={styles.sentTo}>
                  Code sent to <Text style={{ color: C.text, fontWeight: '700' }}>{fullPhone}</Text>
                  {'  '}
                  <Text style={styles.inlineLink} onPress={() => setStep('phone')}>
                    Change
                  </Text>
                </Text>
                <TextInput
                  placeholder="6-digit code"
                  placeholderTextColor={C.textMute}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="sms-otp"
                  maxLength={6}
                  value={code}
                  onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                  style={[styles.input, styles.codeInput]}
                  autoFocus
                />
                <TextInput
                  placeholder="Your name (optional)"
                  placeholderTextColor={C.textMute}
                  value={name}
                  onChangeText={setName}
                  maxLength={40}
                  style={styles.input}
                />
                {error && <Text style={styles.error}>{error}</Text>}
                <Cta label="Let's go" onPress={verify} disabled={busy || !codeOk} busy={busy} />
                <Pressable onPress={sendCode} disabled={busy || resendIn > 0} hitSlop={8}>
                  <Text style={[styles.link, resendIn > 0 && { color: C.textMute }]}>
                    {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                  </Text>
                </Pressable>
              </Animated.View>
            )}
            <Text style={styles.legal}>
              By continuing you agree to our{' '}
              <Text style={styles.inlineLink} onPress={() => openLegal('terms')}>
                Terms of Use
              </Text>{' '}
              (no tolerance for abusive content) and{' '}
              <Text style={styles.inlineLink} onPress={() => openLegal('privacy')}>
                Privacy Policy
              </Text>
              .
            </Text>
          </Animated.View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function Cta({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled: boolean; busy: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled}>
      <LinearGradient colors={G.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.cta, disabled && !busy && { opacity: 0.5 }]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>{label}</Text>}
      </LinearGradient>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, overflow: 'hidden' },
  center: { flex: 1, padding: 24, paddingTop: 28, gap: 16 },
  brand: { alignItems: 'center', gap: 6 },
  stage: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  title: { color: C.text, fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  sub: { color: C.textDim, fontSize: 15 },
  form: { gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  input: { backgroundColor: C.surface, color: C.text, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 16, fontSize: 16, borderWidth: 1, borderColor: C.border },
  cc: { width: 82, textAlign: 'center', paddingHorizontal: 8 },
  codeInput: { fontSize: 24, letterSpacing: 10, textAlign: 'center', fontWeight: '800' },
  sentTo: { color: C.textDim, textAlign: 'center' },
  error: { color: C.like, textAlign: 'center' },
  cta: { borderRadius: 16, paddingVertical: 17, alignItems: 'center', marginTop: 6 },
  ctaText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  link: { color: C.primary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  inlineLink: { color: C.primary, fontWeight: '700' },
  legal: { color: C.textMute, fontSize: 12, textAlign: 'center', lineHeight: 17, paddingBottom: 8 },
});
