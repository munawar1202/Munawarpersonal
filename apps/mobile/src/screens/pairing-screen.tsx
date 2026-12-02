import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { DEFAULT_DEVICE_NAME } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import { cancelRepairing, pair, useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

const DEFAULT_SERVER = process.env.EXPO_PUBLIC_API_URL ?? '';

const label = { color: colors.textMuted, fontSize: 16, fontWeight: '700' } as const;
const input = {
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderWidth: 1,
  borderRadius: 16,
  borderCurve: 'continuous',
  paddingHorizontal: 16,
  paddingVertical: 14,
  fontSize: 20,
  color: colors.text,
} as const;

/** Shown once, the first time the app opens, and again only if the owner locks this phone out. */
export function PairingScreen() {
  const { pairing, lockedOut } = useAppState();
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(pairing?.deviceName || DEFAULT_DEVICE_NAME);
  const [server, setServer] = useState(pairing?.serverUrl ?? DEFAULT_SERVER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!code.trim()) return setError(MESSAGES.pairingCodeRequired);
    if (!server.trim()) return setError(MESSAGES.serverRequired);
    setBusy(true);
    setError(null);
    try {
      await pair(server, code, deviceName || DEFAULT_DEVICE_NAME);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ padding: 24, gap: 20 }}>
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>Pair this phone</Text>
          <Text style={{ color: colors.textMuted, fontSize: 18 }}>
            {lockedOut
              ? 'This phone was locked out. Enter a new code from the back office to keep syncing. Nothing saved on the phone is lost.'
              : 'Enter the code shown in the back office under Phones. You only do this once.'}
          </Text>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={label}>Pairing code</Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="XXXX-XXXX"
            placeholderTextColor={colors.border}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="done"
            maxLength={12}
            style={{ ...input, fontSize: 32, fontWeight: '800', letterSpacing: 4, textAlign: 'center' }}
          />
        </View>

        <View style={{ gap: 8 }}>
          <Text style={label}>Name for this phone</Text>
          <TextInput value={deviceName} onChangeText={setDeviceName} autoCorrect={false} maxLength={60} style={input} />
        </View>

        <View style={{ gap: 8 }}>
          <Text style={label}>Server address</Text>
          <TextInput
            value={server}
            onChangeText={setServer}
            placeholder="192.168.1.20:8060"
            placeholderTextColor={colors.border}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={input}
          />
          <Text style={{ color: colors.textMuted, fontSize: 14 }}>The owner provides this. It rarely changes.</Text>
        </View>

        {error && (
          <View style={{ backgroundColor: colors.danger, borderRadius: 16, borderCurve: 'continuous', padding: 16 }}>
            <Text selectable style={{ color: colors.onDanger, fontSize: 16, fontWeight: '700' }}>
              {error}
            </Text>
          </View>
        )}

        <BigButton label={busy ? 'Pairing…' : 'Pair this phone'} color={colors.brand} onPress={submit} disabled={busy} size="regular" />
        {pairing && <BigButton label="Cancel" color={colors.textMuted} onPress={cancelRepairing} disabled={busy} size="regular" />}
      </ScrollView>
    </SafeAreaView>
  );
}
