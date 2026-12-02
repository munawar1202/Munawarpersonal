import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { colors } from '@/theme/colors';

function formatDuration(ms: number) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function HomeScreen() {
  const [clockedInAt, setClockedInAt] = useState<number | null>(null);
  const [workedBeforeMs, setWorkedBeforeMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (clockedInAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [clockedInAt]);

  const onTheClock = clockedInAt !== null;
  const workedMs = workedBeforeMs + (onTheClock ? Math.max(0, now - clockedInAt) : 0);

  function toggleClock() {
    const pressedAt = Date.now();
    if (clockedInAt === null) {
      setNow(pressedAt);
      setClockedInAt(pressedAt);
    } else {
      setWorkedBeforeMs(workedBeforeMs + (pressedAt - clockedInAt));
      setClockedInAt(null);
    }
  }

  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 20, gap: 20 }}>
      <Text style={{ color: colors.textMuted, fontSize: 20, fontWeight: '600' }}>{today}</Text>

      <View
        style={{
          backgroundColor: colors.surface,
          borderRadius: 24,
          borderCurve: 'continuous',
          padding: 24,
          gap: 4,
        }}>
        <Text style={{ color: colors.textMuted, fontSize: 18, fontWeight: '600' }}>
          {onTheClock ? 'On the clock' : 'Off the clock'}
        </Text>
        <Text
          selectable
          style={{
            color: colors.text,
            fontSize: 56,
            fontWeight: '800',
            fontVariant: ['tabular-nums'],
          }}>
          {formatDuration(workedMs)}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 18 }}>Hours today</Text>
      </View>

      <BigButton
        label={onTheClock ? 'Clock Out' : 'Clock In'}
        color={onTheClock ? colors.stop : colors.go}
        onPress={toggleClock}
      />

      <View
        style={{
          backgroundColor: colors.notice,
          borderRadius: 16,
          borderCurve: 'continuous',
          padding: 16,
        }}>
        <Text style={{ color: colors.onNotice, fontSize: 16, fontWeight: '600' }}>
          Preview build. Nothing is saved yet: hours reset when the app closes.
        </Text>
      </View>

      <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center' }}>
        Version {Constants.expoConfig?.version ?? '?'}
      </Text>
    </ScrollView>
  );
}
