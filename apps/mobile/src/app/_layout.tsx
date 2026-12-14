import { Stack } from 'expo-router/stack';
import { useEffect } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';

import { LockScreen } from '@/screens/lock-screen';
import { SignInScreen } from '@/screens/sign-in-screen';
import { start, useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

export default function RootLayout() {
  const { phase } = useAppState();
  const locked = phase === 'locked';

  useEffect(() => {
    void start();
  }, []);

  useEffect(() => {
    if (locked) Keyboard.dismiss();
  }, [locked]);

  if (phase === 'loading') return <View style={{ flex: 1, backgroundColor: colors.brand }} />;
  if (phase === 'unpaired') return <SignInScreen />;

  // The lock covers the screens instead of replacing them, so a half-filled form or a customer
  // sign-off in progress is still there after unlocking. Nothing underneath can be seen or touched.
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} pointerEvents={locked ? 'none' : 'auto'} accessibilityElementsHidden={locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}>
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: colors.background },
          }}>
          <Stack.Screen name="index" options={{ title: 'Capt Cody', headerLargeTitle: true }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="calendar" options={{ title: 'Calendar' }} />
          <Stack.Screen name="expenses" options={{ title: 'Expenses' }} />
          <Stack.Screen name="expense/new" options={{ title: 'Add Expense' }} />
          <Stack.Screen name="charter/new" options={{ title: 'New Charter' }} />
          <Stack.Screen name="charter/[id]/index" options={{ title: 'Charter' }} />
          <Stack.Screen name="charter/[id]/edit" options={{ title: 'Edit Charter' }} />
          <Stack.Screen name="charter/[id]/start" options={{ title: 'Start Charter' }} />
          <Stack.Screen name="charter/[id]/payment" options={{ title: 'Add Payment' }} />
          <Stack.Screen name="charter/[id]/end" options={{ title: 'End Charter' }} />
          <Stack.Screen name="charter/[id]/cancel" options={{ title: 'Cancel Charter' }} />
          <Stack.Screen name="charter/[id]/reschedule" options={{ title: 'Change Date' }} />
          <Stack.Screen name="charter/[id]/refund" options={{ title: 'Record Refund' }} />
          <Stack.Screen name="charter/[id]/content" options={{ title: 'Trip Photos & Videos' }} />
          <Stack.Screen name="tasks" options={{ title: 'Tasks' }} />
          <Stack.Screen name="task/new" options={{ title: 'New Task' }} />
          <Stack.Screen name="task/[id]" options={{ title: 'Task' }} />
          {/* Customer Mode: no header, no swipe back. The only way out asks for Face ID or the passcode. */}
          <Stack.Screen name="charter/[id]/signoff" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack>
      </View>
      {locked && (
        <View style={StyleSheet.absoluteFill}>
          <LockScreen />
        </View>
      )}
    </View>
  );
}
