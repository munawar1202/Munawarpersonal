import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { CharterCard, charterWhen } from '@/components/charter-card';
import { MonthCalendar } from '@/components/month-calendar';
import { Body, Card, Heading, Screen, TextLink } from '@/components/ui';
import { LoggedDayDetails, WorkDayForm } from '@/components/work-day-form';
import { dayKey, monthBounds } from '@/core/calendar';
import { listCharters } from '@/core/charters';
import { CHARTER_STATUS, DAY_KIND } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { longDayLabel } from '@/core/format';
import { DAY_LABELS } from '@/core/messages';
import { clearDay, listWorkDays, markDay } from '@/core/workdays';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const DAY_COLORS = { project: colors.project, maintenance: colors.maintenance, off: colors.textMuted } as const;

function Key({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

async function read(db: SqlDb, year: number, month: number) {
  const [from, to] = monthBounds(year, month);
  const [charters, days] = await Promise.all([listCharters(db, from, to), listWorkDays(db, dayKey(from), dayKey(to))]);
  return { charters, days };
}

export default function CalendarScreen() {
  const [selected, setSelected] = useState(() => deps.now());
  const [shown, setShown] = useState(() => ({ year: selected.getFullYear(), month: selected.getMonth() }));
  const data = useLocal((db) => read(db, shown.year, shown.month), [shown.year, shown.month]);
  // The day whose maintenance form is open; picking another day closes it.
  const [loggingFor, setLoggingFor] = useState<string | null>(null);

  const key = dayKey(selected);
  // One dot for charters, one for the kind of work day, in the same colours as the key below.
  const marks = new Map<string, string[]>();
  const addMark = (day: string, color: string) => marks.set(day, [...(marks.get(day) ?? []).filter((c) => c !== color), color]);
  data?.charters.filter((c) => c.status !== CHARTER_STATUS.cancelled).forEach((c) => addMark(dayKey(charterWhen(c)), colors.go));
  data?.days.forEach((day) => addMark(day.day, DAY_COLORS[day.kind]));
  const onDay = data?.charters.filter((c) => dayKey(charterWhen(c)) === key) ?? [];
  const mark = data?.days.find((day) => day.day === key) ?? null;

  const change = async (work: (db: SqlDb) => Promise<unknown>) => {
    await work(await getDb());
    await dataChanged();
  };

  return (
    <Screen>
      <MonthCalendar
        year={shown.year}
        month={shown.month}
        onMonthChange={(year, month) => setShown({ year, month })}
        selected={selected}
        onSelect={setSelected}
        marks={marks}
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        <Key color={colors.go} label="Charter" />
        <Key color={colors.project} label="Project day" />
        <Key color={colors.maintenance} label="Maintenance" />
        <Key color={colors.textMuted} label="Day off" />
      </View>

      <View style={{ gap: 12 }}>
        <Heading>{longDayLabel(selected)}</Heading>
        {onDay.length === 0 && !mark && <Body muted>Nothing on this day.</Body>}
        {onDay.map((charter) => (
          <CharterCard key={charter.id} charter={charter} />
        ))}
      </View>

      {mark ? (
        <Card>
          <Heading>{DAY_LABELS[mark.kind]}</Heading>
          <LoggedDayDetails key={mark.id} day={mark} />
          <TextLink label="Not right? Take it off" onPress={() => void change((db) => clearDay(db, deps, key))} />
        </Card>
      ) : loggingFor === key ? (
        <Card>
          <Heading>{DAY_LABELS.maintenance}</Heading>
          <WorkDayForm
            withHours
            saveLabel="Save maintenance day"
            saveColor={colors.brand}
            onCancel={() => setLoggingFor(null)}
            onSave={async (details) => {
              await change((db) => markDay(db, deps, key, DAY_KIND.maintenance, details));
              setLoggingFor(null);
            }}
          />
        </Card>
      ) : (
        <View style={{ gap: 12 }}>
          <BigButton label="Mark as boat maintenance day" color={colors.brand} size="regular" onPress={() => setLoggingFor(key)} />
          <BigButton label="Mark as day off" color={colors.textMuted} size="regular" onPress={() => void change((db) => markDay(db, deps, key, DAY_KIND.off))} />
        </View>
      )}

      <BigButton
        label="Add a charter this day"
        color={colors.brand}
        size="regular"
        onPress={() => router.push({ pathname: '/charter/new', params: { day: key } })}
      />
    </Screen>
  );
}
