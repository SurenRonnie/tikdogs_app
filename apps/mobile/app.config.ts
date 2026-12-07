/// <reference types="node" />
import fs from 'node:fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Extends app.json per build profile (APP_ENV comes from eas.json).
 *
 * - Production must talk to an HTTPS API, so plain-HTTP traffic is switched off there;
 *   demo/preview builds keep it on so they can reach the API on a LAN IP.
 * - Android push (FCM V1) needs google-services.json from Firebase. It is NOT committed:
 *   on EAS it comes from the file environment variable GOOGLE_SERVICES_JSON (a path on the build runner),
 *   locally from ./google-services.json if present.
 * - Push tokens need the EAS project id: set by `eas init` (extra.eas.projectId) or EAS_PROJECT_ID.
 *
 * See DEPLOYMENT.md at the repo root.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const production = process.env.APP_ENV === 'production';

  const plugins = (config.plugins ?? []).map((p) =>
    Array.isArray(p) && p[0] === 'expo-build-properties'
      ? ['expo-build-properties', { android: { usesCleartextTraffic: !production } }]
      : p
  ) as ExpoConfig['plugins'];

  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ?? (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);

  const projectId: string | undefined = process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId;

  if (production) {
    const missing: string[] = [];
    if (!process.env.EXPO_PUBLIC_API_URL?.startsWith('https://')) missing.push('EXPO_PUBLIC_API_URL must be an https:// URL');
    if (!googleServicesFile) missing.push('google-services.json (EAS file variable GOOGLE_SERVICES_JSON) for Android push');
    if (!projectId) missing.push('EAS project id (run `npx eas-cli@latest init`)');
    if (missing.length) throw new Error(`Production build is missing:\n - ${missing.join('\n - ')}`);
  }

  return {
    ...(config as ExpoConfig),
    plugins,
    android: {
      ...config.android,
      versionCode: config.android?.versionCode ?? 1,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    extra: {
      ...config.extra,
      ...(projectId ? { eas: { ...config.extra?.eas, projectId } } : {}),
    },
  };
};
