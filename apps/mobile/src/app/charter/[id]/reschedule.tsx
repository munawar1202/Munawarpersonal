import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWhen, charterWho } from '@/components/charter-card';
import { MonthCalendar } from '@/components/month-calendar';
import { Body, Card, Choice, Field, Heading, Notice, Screen } from '@/components/ui';
import { atTime, minutesIntoDay } from '@/core/calendar';
import { getCharter, rescheduleCharter } from '@/core/charters';
import { SCHEDULE_FIRST_MINUTE, SCHEDULE_LAST_MINUTE, SCHEDULE_STEP_MINUTES } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { longDayLabel, minuteLabel, timeLabel } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const SLOTS: number[] = [];
for (let minute = SCHEDULE_FIRST_MINUTE; minute <= SCHEDULE_LAST_MINUTE; minute += SCHEDULE_STEP_MINUTES) SLOTS.push(minute);

async function read(db: SqlDb, id: string) {
  const [charter, settings] = await Promise.all([getCharter(db, id), getSettings(db)]);
  return charter ? { charter, settings } : null;
}

/** Move a charter to another day or time, with a reason the owner can see. */
export default function RescheduleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const [date, setDate] = useState<Date | null>(null);
  const [shown, setShown] = useState<{ year: number; month: number } | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.charterGone}</Notice>
      </Screen>
    );
  }
  const { charter, settings } = data;
  const current = charterWhen(charter);
  const day = date ?? current;
  const month = shown ?? { year: day.getFullYear(), month: day.getMonth() };
  const time = minute ?? minutesIntoDay(current);
  const slots = SLOTS.includes(time) ? SLOTS : [...SLOTS, time].sort((a, b) => a - b);
  const target = atTime(day, time);
  const unchanged = target.getTime() === current.getTime();

  async function move() {
    setBusy(true);
    setError(null);
    try {
      await rescheduleCharter(await getDb(), deps, id, { start: target, reason: reason ?? '', note });
      await dataChanged();
      router.back();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Heading>{charterWho(charter)}</Heading>
        <Body muted>
          Now: {longDayLabel(current)} at {timeLabel(current)}
        </Body>
      </Card>
      <Card>
        <MonthCalendar year={month.year} month={month.month} onMonthChange={(year, m) => setShown({ year, month: m })} selected={day} onSelect={setDate} />
        <Choice label="New start time" options={slots} value={time} onChange={setMinute} format={minuteLabel} />
      </Card>
      <Card>
        <Choice label="Why is it moving?" options={settings.change_reasons} value={reason} onChange={setReason} />
        <Field label="Note" value={note} onChangeText={setNote} multiline placeholder="Optional" />
      </Card>
      {error && <Notice>{error}</Notice>}
      <BigButton
        label={busy ? 'Saving…' : `Move to ${longDayLabel(target)}, ${timeLabel(target)}`}
        color={colors.brand}
        onPress={() => void move()}
        disabled={busy || unchanged || !reason}
        size="regular"
      />
    </Screen>
  );
}
