import { useEffect } from 'react';
import { Tabs } from 'expo-router';
import { startReportUploads } from '../../reports/reports';
import { startUsage } from '../../usage/usage';
import { startCrashUploads } from '../../crash/crash';
import { Text, type ColorValue } from 'react-native';
import ProfileMenu from '../../components/ProfileMenu';
import { colors, MIN_TAP } from '../../theme/tokens';

const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
  };

/** Bottom navigation from the spec: Queue, Patient, Consult, Rx. */
export default function TabsLayout() {
  // DIG-42: send usage events in the background while signed in.
  useEffect(() => startUsage(), []);
  // DIG-65: upload queued reports while signed in (they wait offline).
  useEffect(() => startReportUploads(), []);
  // DIG-45: send crash reports waiting on the phone while signed in.
  useEffect(() => startCrashUploads(), []);
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTitleStyle: { color: colors.onSurface },
        headerRight: () => <ProfileMenu />,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceVariant,
        tabBarStyle: { minHeight: MIN_TAP + 16 },
        tabBarLabelStyle: { fontSize: 13 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Queue', tabBarIcon: icon('☰'), headerShown: false }} />
      <Tabs.Screen
        name="patient"
        options={{ title: 'Patient', tabBarIcon: icon('👤'), headerShown: false }}
      />
      <Tabs.Screen name="consult" options={{ title: 'Consult', tabBarIcon: icon('✎'), headerShown: false }} />
      <Tabs.Screen name="rx" options={{ title: 'Rx', tabBarIcon: icon('℞'), headerShown: false }} />
    </Tabs>
  );
}
