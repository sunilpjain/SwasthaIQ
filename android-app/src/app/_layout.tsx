import { useEffect } from 'react';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import PrototypeBanner from '../components/PrototypeBanner';
import { SessionProvider, useSession } from '../auth/SessionProvider';
import LockScreen from '../screens/LockScreen';
import LoginScreen from '../screens/LoginScreen';
import { colors } from '../theme/tokens';
import { installCrashReporting, setCrashScreen } from '../crash/crash';

// DIG-45: catch crashes from the very start.
installCrashReporting();

/** Patient screens are only mounted while the session is active (signed in and unlocked). */
function Gate() {
  const { state } = useSession();
  switch (state.status) {
    case 'loading':
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      );
    case 'signedOut':
      return <LoginScreen reason={state.reason} lastUsername={state.lastUsername} />;
    case 'locked':
      return <LockScreen username={state.username} />;
    case 'active':
      return <Stack screenOptions={{ headerShown: false }} />;
  }
}

/** The prototype banner; the Feedback button only once signed in and unlocked (DIG-78). */
function Banner() {
  const { state } = useSession();
  // DIG-45: which screen a crash report comes from (the route only, never its content).
  const path = usePathname();
  useEffect(() => setCrashScreen(path), [path]);
  return <PrototypeBanner feedback={state.status === 'active'} />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.surface }}>
        <StatusBar style="dark" />
        <SessionProvider>
          <Banner />
          <Gate />
        </SessionProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
