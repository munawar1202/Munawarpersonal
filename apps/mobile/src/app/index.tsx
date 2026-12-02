import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { CharterCard } from '@/components/charter-card';
import { SyncBadge } from '@/components/sync-badge';
import { Body, Card, Heading, Screen, TextLink } from '@/components/ui';
import { dayBounds, dayKey } from '@/core/calendar';
import { listCharters } from '@/core/charters';
import { longDayLabel, timeLabel } from '@/core/format';
import { clockIn, clockOut, getOpenShift, workedMsToday, type Shift } from '@/core/shifts';
import { deps, getDb } from '@/platform/database';
import { dataChanged, useAppState } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

function formatDuration(ms: number) {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function HomeScreen() {
  const { dataVersion } = useAppState();
  const [openShift, setOpenShift] = useState<Shift | null>(null);
  const [workedMs, setWorkedMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const onTheClock = openShift !== null;
  const todayKey = dayKey(deps.now());
  const today = useLocal((db) => listCharters(db, ...dayBounds(deps.now())), [todayKey]);

  // Re-read from the phone's database whenever data changed, and every second while on the clock.
  useEffect(() => {
    let cancelled = false;
    async function read() {
      const db = await getDb();
      const [open, worked] = await Promise.all([getOpenShift(db), workedMsToday(db, deps.now())]);
      if (!cancelled) {
        setOpenShift(open);
        setWorkedMs(worked);
      }
    }
    void read();
    const timer = onTheClock ? setInterval(read, 1000) : null;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [dataVersion, onTheClock]);

  async function toggleClock() {
    setBusy(true);
    try {
      const db = await getDb();
      if (openShift) {
        await clockOut(db, deps);
        setOpenShift(null);
      } else {
        setOpenShift(await clockIn(db, deps));
      }
      await dataChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Text style={{ color: colors.textMuted, fontSize: 20, fontWeight: '600' }}>{longDayLabel(deps.now())}</Text>

      <Card style={{ gap: 4 }}>
        <Text style={{ color: colors.textMuted, fontSize: 18, fontWeight: '600' }}>
          {openShift ? `On the clock since ${timeLabel(new Date(openShift.clock_in_at))}` : 'Off the clock'}
        </Text>
        <Text selectable style={{ color: colors.text, fontSize: 56, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
          {formatDuration(workedMs)}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 18 }}>Hours today</Text>
      </Card>

      <BigButton label={openShift ? 'Clock Out' : 'Clock In'} color={openShift ? colors.stop : colors.go} onPress={toggleClock} disabled={busy} />

      <View style={{ gap: 12 }}>
        <Heading>Today&apos;s charters</Heading>
        {today?.length === 0 && <Body muted>Nothing booked for today.</Body>}
        {today?.map((charter) => <CharterCard key={charter.id} charter={charter} />)}
      </View>

      <View style={{ gap: 12 }}>
        <BigButton label="New Charter" color={colors.brand} onPress={() => router.push('/charter/new')} size="regular" />
        <BigButton label="Add Expense" color={colors.brand} onPress={() => router.push('/expense/new')} size="regular" />
        <BigButton label="Calendar" color={colors.textMuted} onPress={() => router.push('/calendar')} size="regular" />
      </View>

      <SyncBadge />

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        <TextLink label="Expenses" onPress={() => router.push('/expenses')} />
        <TextLink label="Settings" onPress={() => router.push('/settings')} />
      </View>
    </Screen>
  );
}
