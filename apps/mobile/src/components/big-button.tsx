import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import Animated from 'react-native-reanimated';

import { colors } from '@/theme/colors';

type Props = {
  label: string;
  color: string;
  onPress: () => void;
};

export function BigButton({ label, color, onPress }: Props) {
  const [pressed, setPressed] = useState(false);

  return (
    <Pressable
      accessibilityRole="button"
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        if (process.env.EXPO_OS === 'ios') {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        }
        onPress();
      }}>
      <Animated.View
        style={{
          minHeight: 120,
          borderRadius: 24,
          borderCurve: 'continuous',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 24,
          backgroundColor: color,
          transform: [{ scale: pressed ? 0.97 : 1 }],
          transitionProperty: ['transform', 'backgroundColor'],
          transitionDuration: 140,
          transitionTimingFunction: 'ease-out',
        }}>
        <Text style={{ color: colors.onAction, fontSize: 34, fontWeight: '800' }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}
