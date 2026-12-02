import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { TextLink } from '@/components/ui';
import { DEFAULT_DEVICE_NAME } from '@/core/constants';
import { MESSAGES } from '@/core/messages';
import { cancelSigningIn, signIn, useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

/** Built into the app once the server is hosted; until then it is typed on this screen. */
const BUILT_IN_SERVER = process.env.EXPO_PUBLIC_API_URL ?? '';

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

/** Shown the first time the app opens, and again only if the owner signs this phone out. */
export function SignInScreen() {
  const { pairing, lockedOut } = useAppState();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(pairing?.serverUrl || BUILT_IN_SERVER);
  const [showServer, setShowServer] = useState(!BUILT_IN_SERVER);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!username.trim()) return setError(MESSAGES.usernameRequired);
    if (!password) return setError(MESSAGES.passwordRequired);
    if (!server.trim()) return setError(MESSAGES.serverRequired);
    setBusy(true);
    setError(null);
    try {
      await signIn(server, username, password, pairing?.deviceName || DEFAULT_DEVICE_NAME);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: 24, gap: 20 }}>
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>
            Sign in
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 18 }}>
            {lockedOut
              ? 'This phone was signed out. Sign in again to keep syncing. Nothing saved on the phone is lost.'
              : 'Use the user ID and password from the owner. You only do this once.'}
          </Text>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={label}>User ID</Text>
          <TextInput
            accessibilityLabel="User ID"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            returnKeyType="next"
            style={input}
          />
        </View>

        <View style={{ gap: 8 }}>
          <Text style={label}>Password</Text>
          <TextInput
            accessibilityLabel="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            style={input}
          />
        </View>

        {showServer ? (
          <View style={{ gap: 8 }}>
            <Text style={label}>Server address</Text>
            <TextInput
              accessibilityLabel="Server address"
              value={server}
              onChangeText={setServer}
              placeholder="192.168.1.20:8060"
              placeholderTextColor={colors.border}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={input}
            />
            <Text style={{ color: colors.textMuted, fontSize: 14 }}>The owner provides this.</Text>
          </View>
        ) : (
          <TextLink label="Change server" color={colors.textMuted} onPress={() => setShowServer(true)} />
        )}

        {error && (
          <View accessibilityRole="alert" style={{ backgroundColor: colors.danger, borderRadius: 16, borderCurve: 'continuous', padding: 16 }}>
            <Text selectable style={{ color: colors.onDanger, fontSize: 16, fontWeight: '700' }}>
              {error}
            </Text>
          </View>
        )}

        <BigButton label={busy ? 'Signing in…' : 'Sign in'} color={colors.brand} onPress={() => void submit()} disabled={busy} size="regular" />
        {pairing && <BigButton label="Cancel" color={colors.textMuted} onPress={cancelSigningIn} disabled={busy} size="regular" />}
      </ScrollView>
    </SafeAreaView>
  );
}
