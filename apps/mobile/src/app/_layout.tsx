import { Stack } from 'expo-router/stack';
import { useEffect } from 'react';
import { View } from 'react-native';

import { LockScreen } from '@/screens/lock-screen';
import { PairingScreen } from '@/screens/pairing-screen';
import { start, useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

export default function RootLayout() {
  const { phase } = useAppState();

  useEffect(() => {
    void start();
  }, []);

  // Pairing and the lock sit in front of everything: no route can be reached around them.
  if (phase === 'loading') return <View style={{ flex: 1, backgroundColor: colors.brand }} />;
  if (phase === 'unpaired') return <PairingScreen />;
  if (phase === 'locked') return <LockScreen />;

  return (
    <Stack
      screenOptions={{
        headerLargeTitle: true,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Screen name="index" options={{ title: 'Capt Cody' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings', headerLargeTitle: false }} />
    </Stack>
  );
}
