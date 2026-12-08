import Constants from 'expo-constants';
import type { ReactNode } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { SyncBadge } from '@/components/sync-badge';
import { setLockEnabled, setVideosOnMobileData, startSigningIn, syncNow, useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 56 }}>
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '600', flexShrink: 1 }}>{label}</Text>
      {children}
    </View>
  );
}

const Value = ({ children }: { children: ReactNode }) => (
  <Text selectable style={{ color: colors.textMuted, fontSize: 16, flexShrink: 1, textAlign: 'right' }}>
    {children}
  </Text>
);

const card = { backgroundColor: colors.surface, borderRadius: 24, borderCurve: 'continuous', paddingHorizontal: 20, paddingVertical: 8 } as const;

export default function SettingsScreen() {
  const { pairing, lockEnabled, canLock, sync, lockedOut, videosOnMobileData } = useAppState();
  const lastSynced = sync.lastSyncedAt
    ? new Date(sync.lastSyncedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'Never';

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, gap: 20 }}>
      <View style={card}>
        <Row label="Lock with Face ID or passcode">
          <Switch value={lockEnabled && canLock} onValueChange={(value) => void setLockEnabled(value)} disabled={!canLock} />
        </Row>
        {!canLock && (
          <Text style={{ color: colors.textMuted, fontSize: 14, paddingBottom: 12 }}>
            This phone has no passcode or Face ID set up, so the app cannot lock. Set one in the iPhone&apos;s Settings.
          </Text>
        )}
      </View>

      <View style={card}>
        <Row label="Upload trip videos over mobile data">
          <Switch value={videosOnMobileData} onValueChange={(value) => void setVideosOnMobileData(value)} />
        </Row>
        <Text style={{ color: colors.textMuted, fontSize: 14, paddingBottom: 12 }}>
          Off: videos wait for Wi-Fi, so they do not use up your data plan. Photos always upload.
        </Text>
      </View>

      <View style={{ gap: 12 }}>
        <SyncBadge />
        <View style={card}>
          <Row label="Last synced">
            <Value>{lastSynced}</Value>
          </Row>
          <Row label="This phone">
            <Value>{pairing?.deviceName}</Value>
          </Row>
          <Row label="Server">
            <Value>{pairing?.serverUrl}</Value>
          </Row>
        </View>
        <BigButton label={sync.syncing ? 'Syncing…' : 'Sync now'} color={colors.brand} onPress={() => void syncNow()} disabled={sync.syncing || lockedOut} size="regular" />
        <BigButton label="Sign in again" color={colors.textMuted} onPress={startSigningIn} size="regular" />
      </View>

      <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center' }}>
        Version {Constants.expoConfig?.version ?? '?'}
      </Text>
    </ScrollView>
  );
}
