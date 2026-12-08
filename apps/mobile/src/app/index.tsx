import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { CharterCard } from '@/components/charter-card';
import { SyncBadge } from '@/components/sync-badge';
import { TodayCard } from '@/components/today-card';
import { Body, Heading, Screen, TextLink } from '@/components/ui';
import { WeekCard } from '@/components/week-card';
import { dayBounds, dayKey } from '@/core/calendar';
import { listCharters } from '@/core/charters';
import { CHARTER_STATUS } from '@/core/constants';
import { postsWaiting } from '@/core/messages';
import { waitingPostsCount } from '@/core/posts';
import { longDayLabel } from '@/core/format';
import { deps } from '@/platform/database';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

export default function HomeScreen() {
  const todayKey = dayKey(deps.now());
  const today = useLocal((db) => listCharters(db, ...dayBounds(deps.now())), [todayKey]);
  const postsToDo = useLocal(waitingPostsCount, []);
  const hasCharterToday = (today ?? []).some((charter) => charter.status !== CHARTER_STATUS.cancelled);

  return (
    <Screen>
      <Text style={{ color: colors.textMuted, fontSize: 20, fontWeight: '600' }}>{longDayLabel(deps.now())}</Text>

      <View style={{ gap: 12 }}>
        <Heading>Today&apos;s charters</Heading>
        {today?.length === 0 && <Body muted>Nothing booked for today.</Body>}
        {today?.map((charter) => <CharterCard key={charter.id} charter={charter} />)}
      </View>

      <TodayCard hasCharterToday={hasCharterToday} />

      {Boolean(postsToDo) && (
        <BigButton label={postsWaiting(postsToDo ?? 0)} color={colors.project} onPress={() => router.push('/posts')} size="regular" />
      )}

      <View style={{ gap: 12 }}>
        <BigButton label="New Charter" color={colors.brand} onPress={() => router.push('/charter/new')} size="regular" />
        <BigButton label="Add Expense" color={colors.brand} onPress={() => router.push('/expense/new')} size="regular" />
        <BigButton label="Calendar" color={colors.textMuted} onPress={() => router.push('/calendar')} size="regular" />
      </View>

      <WeekCard />

      <SyncBadge />

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        <TextLink label="Expenses" onPress={() => router.push('/expenses')} />
        <TextLink label="Posts" onPress={() => router.push('/posts')} />
        <TextLink label="Settings" onPress={() => router.push('/settings')} />
      </View>
    </Screen>
  );
}
