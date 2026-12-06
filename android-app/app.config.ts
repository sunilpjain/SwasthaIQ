import type { ExpoConfig } from 'expo/config';

/**
 * "SwasthyaIQ" (Arihant Clinic prototype) — Android only (no iPhone or web app in the prototype).
 * APP_ENV picks the backend: dev (default) or demo. EAS build profiles set it (eas.json).
 */
const appEnv = process.env.EXPO_PUBLIC_APP_ENV === 'demo' ? 'demo' : 'dev';
const projectId = '217ca44a-3f46-47ef-9515-483839cd036e'; // @swasthyaiq/swasthyaiq-arihant

const config: ExpoConfig = {
  // The name under the icon and in Play Console (29 Nov): the dev build says so.
  name: appEnv === 'demo' ? 'SwasthyaIQ' : 'SwasthyaIQ (dev)',
  owner: 'swasthyaiq', // Expo account (DIG-21)
  slug: 'swasthyaiq-arihant',
  scheme: 'swasthyaiq',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  platforms: ['android'],
  android: {
    package:
      appEnv === 'demo' ? 'in.cognihealth.swasthyaiq.arihant' : 'in.cognihealth.swasthyaiq.arihant.dev',
    adaptiveIcon: {
      backgroundColor: '#00695C',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      'android.permission.USE_BIOMETRIC',
    ],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-local-authentication', { faceIDPermission: false }],
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 29, // Android 10+
          // DIG-62: SDK 58 turns R8 on for release builds by default. R8 broke Google's ML Kit
          // document scanner (a null inside its own logger set-up, before the scanner opens).
          // A prototype doesn't need the smaller APK, so R8 stays off for every build.
          enableMinifyInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
        },
      },
    ],
    // DIG-65: photos come from Android's photo picker, which needs no permission; the camera is the
    // ML Kit document scanner, which runs in Google Play services. So the picker adds no camera
    // permission. DIG-56: the microphone is no longer blocked (microphonePermission: false would
    // put RECORD_AUDIO in blockedPermissions and strip it); dictation records with it.
    ['expo-image-picker', { cameraPermission: false }],
  ],
  experiments: { typedRoutes: true },
  /**
   * DIG-46: over-the-air JavaScript fixes (Expo Updates). The fingerprint policy gives every
   * native build its own runtime version, so an update only reaches builds with the same native
   * code. Each EAS profile has its own channel (eas.json); updates are published from CI.
   */
  runtimeVersion: { policy: 'fingerprint' },
  updates: {
    url: `https://u.expo.dev/${projectId}`,
    checkAutomatically: 'ON_LOAD',
    // Start with the installed bundle straight away; a downloaded fix applies on the next start.
    fallbackToCacheTimeout: 0,
  },
  extra: {
    appEnv,
    eas: { projectId },
  },
};

export default config;
