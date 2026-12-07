import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { C } from '@/constants/theme';
import { useAuth } from '@/lib/auth-store';
import { usePushNotifications } from '@/lib/push';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, primary: C.primary } };

export default function RootLayout() {
  const { ready, token, load } = useAuth();

  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);
  usePushNotifications(ready && !!token);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade' }}>
            <Stack.Protected guard={!!token}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="pawpal" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="breed-scanner" options={{ animation: 'slide_from_bottom' }} />
            </Stack.Protected>
            <Stack.Protected guard={!token}>
              <Stack.Screen name="sign-in" />
            </Stack.Protected>
          </Stack>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
