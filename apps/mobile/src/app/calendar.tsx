import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { CharterCard, charterWhen } from '@/components/charter-card';
import { MonthCalendar } from '@/components/month-calendar';
import { Body, Heading, Screen } from '@/components/ui';
import { dayKey, monthBounds } from '@/core/calendar';
import { listCharters } from '@/core/charters';
import { CHARTER_STATUS } from '@/core/constants';
import { longDayLabel } from '@/core/format';
import { deps } from '@/platform/database';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

export default function CalendarScreen() {
  const [selected, setSelected] = useState(() => deps.now());
  const [shown, setShown] = useState(() => ({ year: selected.getFullYear(), month: selected.getMonth() }));
  const charters = useLocal((db) => listCharters(db, ...monthBounds(shown.year, shown.month)), [shown.year, shown.month]);

  const marked = new Set(charters?.filter((c) => c.status !== CHARTER_STATUS.cancelled).map((c) => dayKey(charterWhen(c))));
  const onDay = charters?.filter((c) => dayKey(charterWhen(c)) === dayKey(selected)) ?? [];

  return (
    <Screen>
      <MonthCalendar
        year={shown.year}
        month={shown.month}
        onMonthChange={(year, month) => setShown({ year, month })}
        selected={selected}
        onSelect={setSelected}
        marked={marked}
      />

      <View style={{ gap: 12 }}>
        <Heading>{longDayLabel(selected)}</Heading>
        {onDay.length === 0 && <Body muted>No charters this day.</Body>}
        {onDay.map((charter) => (
          <CharterCard key={charter.id} charter={charter} />
        ))}
      </View>

      <BigButton
        label="Add a charter this day"
        color={colors.brand}
        size="regular"
        onPress={() => router.push({ pathname: '/charter/new', params: { day: dayKey(selected) } })}
      />
    </Screen>
  );
}
