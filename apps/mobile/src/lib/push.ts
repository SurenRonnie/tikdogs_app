import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { api } from './api';

/**
 * Push notifications: Expo Push Service → FCM V1 (Android, needs google-services.json + FCM key in EAS)
 * and APNs (iOS, key managed by EAS). Remote push doesn't work in Expo Go (SDK 53+), only in
 * development/preview/production builds, so registration is skipped there.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Routes a notification may open (sent by the API in data.url) */
const ALLOWED = ['/', '/profile', '/rewards', '/create', '/discover'];

async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web' || isExpoGo) return null;
  if (!projectId) {
    console.warn('[push] no EAS projectId — run `eas init` and set EAS_PROJECT_ID (see DEPLOYMENT.md)');
    return null;
  }
  // Android: the channel must exist before asking (Android 13+ shows the prompt only then)
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Likes, comments & rewards',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 120, 180],
      lightColor: '#FF6B3D',
    });
  }
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return null;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data;
}

async function register(token: string) {
  await api.post('/auth/push-tokens', { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
}

function openFromNotification(response: Notifications.NotificationResponse | null | undefined) {
  const url = response?.notification.request.content.data?.url;
  if (typeof url === 'string' && ALLOWED.includes(url)) router.push(url as Href);
}

/**
 * Mount once in the root layout. Registers this device while logged in, unregisters on logout,
 * keeps the token fresh when it rotates, and opens the right screen when a notification is tapped.
 */
export function usePushNotifications(loggedIn: boolean) {
  const registered = useRef<string | null>(null);

  useEffect(() => {
    if (!loggedIn) {
      const old = registered.current;
      registered.current = null;
      // Logged out: stop sending this account's notifications to this phone
      if (old) api.post('/auth/push-tokens/remove', { token: old }).catch(() => {});
      return;
    }
    let cancelled = false;
    getToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        await register(token);
        registered.current = token;
      })
      .catch((e) => console.warn('[push] registration failed:', e?.message ?? e));

    // FCM/APNs can rotate the device token; re-read the Expo token and re-register
    const sub = Notifications.addPushTokenListener(() => {
      getToken()
        .then((t) => t && register(t).then(() => (registered.current = t)))
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [loggedIn]);

  // Taps while the app is running or in the background
  useEffect(() => {
    if (!loggedIn) return;
    const sub = Notifications.addNotificationResponseReceivedListener(openFromNotification);
    return () => sub.remove();
  }, [loggedIn]);

  // Tap that cold-started the app
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (loggedIn && last) {
      openFromNotification(last);
      Notifications.clearLastNotificationResponse();
    }
  }, [loggedIn, last]);
}
