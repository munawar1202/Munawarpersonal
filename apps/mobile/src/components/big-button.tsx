import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import Animated from 'react-native-reanimated';

import { colors } from '@/theme/colors';

type Props = {
  label: string;
  color: string;
  onPress: () => void;
  disabled?: boolean;
  /** `hero` is the one main action on a screen; `regular` is everything else. */
  size?: 'hero' | 'regular';
};

export function BigButton({ label, color, onPress, disabled = false, size = 'hero' }: Props) {
  const [pressed, setPressed] = useState(false);
  const hero = size === 'hero';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        if (process.env.EXPO_OS === 'ios') {
          Haptics.impactAsync(hero ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Light);
        }
        onPress();
      }}>
      <Animated.View
        style={{
          minHeight: hero ? 120 : 64,
          borderRadius: hero ? 24 : 18,
          borderCurve: 'continuous',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 24,
          backgroundColor: color,
          opacity: disabled ? 0.5 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
          transitionProperty: ['transform', 'backgroundColor', 'opacity'],
          transitionDuration: 140,
          transitionTimingFunction: 'ease-out',
        }}>
        <Text style={{ color: colors.onAction, fontSize: hero ? 34 : 20, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}
