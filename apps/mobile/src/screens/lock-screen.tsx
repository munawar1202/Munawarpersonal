import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { unlock } from '@/state/app-store';
import { colors } from '@/theme/colors';

export function LockScreen() {
  // Ask straight away, so opening the app is one glance at the phone, not a tap and a glance.
  useEffect(() => {
    void unlock();
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.brand }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 32 }}>
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.onAction, fontSize: 40, fontWeight: '800', textAlign: 'center' }}>Capt Cody</Text>
          <Text style={{ color: colors.onAction, fontSize: 18, textAlign: 'center', opacity: 0.85 }}>
            Locked. Your data is safe on this phone.
          </Text>
        </View>
        <BigButton label="Unlock" color={colors.go} onPress={() => void unlock()} size="regular" />
      </View>
    </SafeAreaView>
  );
}
