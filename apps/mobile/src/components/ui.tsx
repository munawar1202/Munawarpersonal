import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, type KeyboardTypeOptions, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { colors } from '@/theme/colors';

/** Everything tappable shrinks slightly while held, so wet or gloved fingers get an answer. */
export function Tap({
  onPress,
  disabled = false,
  style,
  label,
  children,
}: {
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  label?: string;
  children: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={6}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        if (process.env.EXPO_OS === 'ios') Haptics.selectionAsync();
        onPress();
      }}>
      <Animated.View
        style={[
          style,
          {
            opacity: disabled ? 0.5 : 1,
            transform: [{ scale: pressed ? 0.97 : 1 }],
            transitionProperty: ['transform', 'opacity', 'backgroundColor'],
            transitionDuration: 140,
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

export function Screen({ children, scrollEnabled = true }: { children: ReactNode; scrollEnabled?: boolean }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      scrollEnabled={scrollEnabled}
      contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 48 }}>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ backgroundColor: colors.surface, borderRadius: 24, borderCurve: 'continuous', padding: 20, gap: 12 }, style]}>
      {children}
    </View>
  );
}

export const Heading = ({ children }: { children: ReactNode }) => (
  <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>
    {children}
  </Text>
);

export const Label = ({ children }: { children: ReactNode }) => (
  <Text style={{ color: colors.textMuted, fontSize: 16, fontWeight: '700' }}>{children}</Text>
);

export const Body = ({ children, muted = false }: { children: ReactNode; muted?: boolean }) => (
  <Text selectable style={{ color: muted ? colors.textMuted : colors.text, fontSize: 18 }}>
    {children}
  </Text>
);

export function Row({ label, value, strong = false }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 }}>
      <Text style={{ color: colors.textMuted, fontSize: 18, fontWeight: '600', flexShrink: 1 }}>{label}</Text>
      <Text
        selectable
        style={{ color: colors.text, fontSize: strong ? 24 : 18, fontWeight: strong ? '800' : '600', fontVariant: ['tabular-nums'], flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline = false,
  autoCapitalize = 'sentences',
  prefix,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words';
  prefix?: string;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          backgroundColor: colors.background,
          borderColor: colors.border,
          borderWidth: 2,
          borderRadius: 16,
          borderCurve: 'continuous',
          paddingHorizontal: 16,
        }}>
        {prefix && <Text style={{ color: colors.textMuted, fontSize: 22, fontWeight: '700', marginRight: 6 }}>{prefix}</Text>}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.border}
          keyboardType={keyboardType}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          style={{ flex: 1, minHeight: multiline ? 96 : 56, paddingVertical: 12, fontSize: 22, color: colors.text, textAlignVertical: multiline ? 'top' : 'center' }}
        />
      </View>
    </View>
  );
}

/** Pick one from a short list, as big chips rather than a tiny dropdown. */
export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
  format = String,
}: {
  label?: string;
  options: readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  format?: (option: T) => string;
}) {
  return (
    <View style={{ gap: 8 }}>
      {label && <Label>{label}</Label>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <Tap
              key={String(option)}
              onPress={() => onChange(option)}
              label={format(option)}
              style={{
                minHeight: 52,
                minWidth: 64,
                paddingHorizontal: 18,
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: 16,
                borderCurve: 'continuous',
                borderWidth: 2,
                borderColor: selected ? colors.brand : colors.border,
                backgroundColor: selected ? colors.brand : colors.background,
              }}>
              <Text style={{ color: selected ? colors.onAction : colors.text, fontSize: 18, fontWeight: '700' }}>{format(option)}</Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  min = 1,
  max = 99,
  step = 1,
  format = String,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  format?: (value: number) => string;
}) {
  const button = {
    width: 64,
    height: 56,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;
  const sign = { color: colors.onAction, fontSize: 30, fontWeight: '800', lineHeight: 34 } as const;
  return (
    <View style={{ gap: 8 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Tap onPress={() => onChange(Math.max(min, value - step))} disabled={value <= min} label={`Fewer ${label}`} style={button}>
          <Text style={sign}>−</Text>
        </Tap>
        <Text style={{ color: colors.text, fontSize: 32, fontWeight: '800', minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{format(value)}</Text>
        <Tap onPress={() => onChange(Math.min(max, value + step))} disabled={value >= max} label={`More ${label}`} style={button}>
          <Text style={sign}>+</Text>
        </Tap>
      </View>
    </View>
  );
}

export function Notice({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'notice' | 'good' }) {
  const [background, color] =
    tone === 'danger' ? [colors.danger, colors.onDanger] : tone === 'good' ? [colors.good, colors.onGood] : [colors.notice, colors.onNotice];
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: background, borderRadius: 16, borderCurve: 'continuous', paddingVertical: 12, paddingHorizontal: 16 }}>
      <Text selectable style={{ color, fontSize: 16, fontWeight: '700' }}>
        {children}
      </Text>
    </View>
  );
}

export function TextLink({ label, onPress, color = colors.brand }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Tap onPress={onPress} label={label} style={{ alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 20 }}>
      <Text style={{ color, fontSize: 18, fontWeight: '700' }}>{label}</Text>
    </Tap>
  );
}
