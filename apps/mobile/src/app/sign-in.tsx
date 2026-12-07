import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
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
  wrong_credentials: 'Email or password is incorrect.',
  email_taken: 'An account with this email already exists. Log in instead.',
  too_many_attempts: 'Too many tries. Please wait a few minutes and try again.',
  wrong_code: 'That code isn’t right, or it expired. Try again.',
  reset_unavailable: 'Password reset isn’t available right now. Contact support via tikdogs.com.',
  account_suspended: 'This account is suspended for breaking our community rules.',
  invalid_phone: 'That phone number doesn’t look right. Include your country code.',
};
const errorText = (e: any) => {
  if (!e?.response) return `Can’t reach the server (${API_URL}).`;
  const d = e.response.data;
  if (d?.error === 'validation') return d.issues?.[0]?.message ?? 'Please check the details you entered.';
  return ERRORS[d?.error] ?? 'Something went wrong. Please try again.';
};

const openLegal = (page: 'terms' | 'privacy') => WebBrowser.openBrowserAsync(`${API_URL}/legal/${page}`);
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
const RESEND_AFTER = 30;
const HERO_SIZE = 330;

type Mode = 'login' | 'signup' | 'forgot' | 'reset' | 'phone' | 'code';
type Options = { devLogin: boolean; otp: boolean; passwordReset: boolean };

/**
 * Login with email + password (sign up creates the account). Forgot password emails a 6-digit code.
 * Phone + SMS code appears only when the server has an SMS provider (OTP_PROVIDER=twilio).
 * "Quick demo login" appears only when the server has ALLOW_DEV_LOGIN on (never in production).
 */
export default function SignIn() {
  const setToken = useAuth((s) => s.setToken);
  const [mode, setMode] = useState<Mode>('login');
  const [opts, setOpts] = useState<Options>({ devLogin: false, otp: false, passwordReset: false });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [cc, setCc] = useState('+91');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [heroScale, setHeroScale] = useState(1);

  const fullPhone = `${cc.trim().startsWith('+') ? cc.trim() : `+${cc.trim()}`}${phone.replace(/\D/g, '')}`;

  useEffect(() => {
    api
      .get<Options>('/auth/options')
      .then((r) => setOpts({ devLogin: !!r.data.devLogin, otp: !!r.data.otp, passwordReset: !!r.data.passwordReset }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const go = (m: Mode) => {
    setError(null);
    setInfo(null);
    setMode(m);
  };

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
  const loginWith = async (path: string, body: object) => {
    const { data } = await api.post(path, body);
    await setToken(data.token);
  };

  const login = () => run(() => loginWith('/auth/login', { email: email.trim(), password }));
  const signup = () => run(() => loginWith('/auth/signup', { email: email.trim(), password, displayName: name.trim() }));
  const sendReset = () =>
    run(async () => {
      await api.post('/auth/password/forgot', { email: email.trim() });
      setCode('');
      setPassword('');
      go('reset');
      setInfo(`If an account exists for ${email.trim()}, we emailed it a 6-digit code.`);
      setResendIn(RESEND_AFTER);
    });
  const resetPassword = () => run(() => loginWith('/auth/password/reset', { email: email.trim(), code, password }));
  const sendSms = () =>
    run(async () => {
      await api.post('/auth/otp/start', { phone: fullPhone });
      setCode('');
      go('code');
      setResendIn(RESEND_AFTER);
    });
  const verifySms = () => run(() => loginWith('/auth/otp/verify', { phone: fullPhone, code, displayName: name.trim() || undefined }));
  const demoLogin = () => run(() => loginWith('/auth/dev-login', { phone: '9000000000' }));

  const emailOk = isEmail(email);
  const pwOk = password.length >= 8;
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

          {/* Hero scales down when the keyboard or a longer form leaves less room */}
          <View style={styles.stage} onLayout={(e) => setHeroScale(Math.max(0.35, Math.min(1, e.nativeEvent.layout.height / HERO_SIZE)))}>
            <View style={{ transform: [{ scale: heroScale }], alignItems: 'center' }}>
              <HeroOrbit />
              {heroScale > 0.8 && <FeatureTicker />}
            </View>
          </View>

          <Animated.View entering={FadeInDown.delay(200).springify()} style={styles.form}>
            {(mode === 'login' || mode === 'signup') && (
              <Animated.View key="auth" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                <View style={styles.segment}>
                  {(['login', 'signup'] as const).map((m) => (
                    <Pressable key={m} onPress={() => go(m)} style={[styles.segBtn, mode === m && styles.segOn]}>
                      <Text style={[styles.segText, mode === m && { color: C.text }]}>{m === 'login' ? 'Log in' : 'Sign up'}</Text>
                    </Pressable>
                  ))}
                </View>
                {mode === 'signup' && (
                  <Field icon="person-outline" placeholder="Your name" value={name} onChangeText={setName} maxLength={40} autoComplete="name" textContentType="name" />
                )}
                <Field
                  icon="mail-outline"
                  placeholder="Email"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType={mode === 'signup' ? 'username' : 'emailAddress'}
                />
                <PasswordField value={password} onChangeText={setPassword} isNew={mode === 'signup'} />
                {error && <Text style={styles.error}>{error}</Text>}
                {mode === 'login' ? (
                  <Cta label="Log in" onPress={login} disabled={busy || !emailOk || !password} busy={busy} />
                ) : (
                  <Cta label="Create account" onPress={signup} disabled={busy || !emailOk || !pwOk || !name.trim()} busy={busy} />
                )}
                <View style={styles.links}>
                  {mode === 'login' && opts.passwordReset && <Link label="Forgot password?" onPress={() => go('forgot')} />}
                  {opts.otp && <Link label="Use phone number" onPress={() => go('phone')} />}
                  {opts.devLogin && <Link label="Quick demo login" onPress={demoLogin} muted />}
                </View>
              </Animated.View>
            )}

            {mode === 'forgot' && (
              <Animated.View key="forgot" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                <Text style={styles.heading}>Reset your password</Text>
                <Text style={styles.hint}>Enter your account email and we&apos;ll send you a 6-digit code.</Text>
                <Field icon="mail-outline" placeholder="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
                {error && <Text style={styles.error}>{error}</Text>}
                <Cta label="Send code" onPress={sendReset} disabled={busy || !emailOk} busy={busy} />
                <Link label="Back to log in" onPress={() => go('login')} />
              </Animated.View>
            )}

            {mode === 'reset' && (
              <Animated.View key="reset" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                {info && <Text style={styles.hint}>{info}</Text>}
                <CodeField value={code} onChangeText={setCode} />
                <PasswordField value={password} onChangeText={setPassword} isNew placeholder="New password (8+ characters)" />
                {error && <Text style={styles.error}>{error}</Text>}
                <Cta label="Reset & log in" onPress={resetPassword} disabled={busy || !codeOk || !pwOk} busy={busy} />
                <View style={styles.links}>
                  <Link label={resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'} onPress={sendReset} disabled={busy || resendIn > 0} />
                  <Link label="Back to log in" onPress={() => go('login')} />
                </View>
              </Animated.View>
            )}

            {mode === 'phone' && (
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
                <Cta label="Send code" onPress={sendSms} disabled={busy || phone.replace(/\D/g, '').length < 6} busy={busy} />
                <Link label="Use email instead" onPress={() => go('login')} />
              </Animated.View>
            )}

            {mode === 'code' && (
              <Animated.View key="code" entering={FadeIn} exiting={FadeOut.duration(120)} style={styles.form}>
                <Text style={styles.hint}>
                  Code sent to <Text style={{ color: C.text, fontWeight: '700' }}>{fullPhone}</Text>
                </Text>
                <CodeField value={code} onChangeText={setCode} sms />
                <Field icon="person-outline" placeholder="Your name (optional)" value={name} onChangeText={setName} maxLength={40} />
                {error && <Text style={styles.error}>{error}</Text>}
                <Cta label="Let's go" onPress={verifySms} disabled={busy || !codeOk} busy={busy} />
                <View style={styles.links}>
                  <Link label={resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'} onPress={sendSms} disabled={busy || resendIn > 0} />
                  <Link label="Change number" onPress={() => go('phone')} />
                </View>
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

function Field({ icon, style, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.field}>
      <Ionicons name={icon} size={18} color={C.textMute} />
      <TextInput placeholderTextColor={C.textMute} style={[styles.fieldInput, style]} {...props} />
    </View>
  );
}

function PasswordField({
  value,
  onChangeText,
  isNew,
  placeholder,
}: {
  value: string;
  onChangeText: (t: string) => void;
  isNew?: boolean;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <View style={styles.field}>
      <Ionicons name="lock-closed-outline" size={18} color={C.textMute} />
      <TextInput
        placeholder={placeholder ?? (isNew ? 'Password (8+ characters)' : 'Password')}
        placeholderTextColor={C.textMute}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        textContentType={isNew ? 'newPassword' : 'password'}
        maxLength={128}
        style={styles.fieldInput}
      />
      <Pressable onPress={() => setShow((s) => !s)} hitSlop={10} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
        <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={C.textMute} />
      </Pressable>
    </View>
  );
}

function CodeField({ value, onChangeText, sms }: { value: string; onChangeText: (t: string) => void; sms?: boolean }) {
  return (
    <TextInput
      placeholder="6-digit code"
      placeholderTextColor={C.textMute}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete={sms ? 'sms-otp' : 'one-time-code'}
      maxLength={6}
      value={value}
      onChangeText={(t) => onChangeText(t.replace(/\D/g, ''))}
      style={[styles.input, styles.codeInput]}
      autoFocus
    />
  );
}

function Link({ label, onPress, disabled, muted }: { label: string; onPress: () => void; disabled?: boolean; muted?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8}>
      <Text style={[styles.link, (disabled || muted) && { color: C.textMute }]}>{label}</Text>
    </Pressable>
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
  center: { flex: 1, padding: 24, paddingTop: 20, gap: 12 },
  brand: { alignItems: 'center', gap: 6 },
  stage: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  title: { color: C.text, fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  sub: { color: C.textDim, fontSize: 15 },
  form: { gap: 11 },
  segment: { flexDirection: 'row', backgroundColor: C.surface, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: C.border },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  segOn: { backgroundColor: C.surfaceHi },
  segText: { color: C.textMute, fontWeight: '800', fontSize: 15 },
  row: { flexDirection: 'row', gap: 10 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  fieldInput: { flex: 1, color: C.text, fontSize: 16, paddingVertical: 15 },
  input: { backgroundColor: C.surface, color: C.text, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 15, fontSize: 16, borderWidth: 1, borderColor: C.border },
  cc: { width: 82, textAlign: 'center', paddingHorizontal: 8 },
  codeInput: { fontSize: 24, letterSpacing: 10, textAlign: 'center', fontWeight: '800' },
  heading: { color: C.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  hint: { color: C.textDim, textAlign: 'center', lineHeight: 20 },
  error: { color: C.like, textAlign: 'center' },
  cta: { borderRadius: 16, paddingVertical: 16, alignItems: 'center', marginTop: 4 },
  ctaText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  links: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 20, rowGap: 8 },
  link: { color: C.primary, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  inlineLink: { color: C.primary, fontWeight: '700' },
  legal: { color: C.textMute, fontSize: 12, textAlign: 'center', lineHeight: 17, paddingBottom: 6 },
});
