import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { BigButton } from '@/components/big-button';
import { Body, Card, Choice, Heading, Notice, TextLink } from '@/components/ui';
import { LoggedDayDetails, WorkDayForm } from '@/components/work-day-form';
import { dayKey } from '@/core/calendar';
import { DAY_KIND } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { hoursLabel, timeLabel } from '@/core/format';
import { DAY_LABELS, MESSAGES } from '@/core/messages';
import { getSettings } from '@/core/settings';
import { clearDay, endProjectDay, getOpenProjectDay, getWorkDay, markDay, projectDayResult, startProjectDay } from '@/core/workdays';
import { deps, getDb } from '@/platform/database';
import { currentPosition } from '@/platform/location';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

async function read(db: SqlDb, today: string) {
  const [settings, open, mark] = await Promise.all([getSettings(db), getOpenProjectDay(db), getWorkDay(db, today)]);
  return { settings, open, mark };
}

/** What kind of day today is. A charter day needs nothing here: running a charter makes it one. */
export function TodayCard({ hasCharterToday }: { hasCharterToday: boolean }) {
  const today = dayKey(deps.now());
  const data = useLocal((db) => read(db, today), [today]);
  const [site, setSite] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [loggingMaintenance, setLoggingMaintenance] = useState(false);
  const [, setTick] = useState(0);
  const running = Boolean(data?.open);

  // Keeps "hours so far" moving while a project day is running.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => clearInterval(timer);
  }, [running]);

  if (!data) return null;
  const { settings, open, mark } = data;

  async function act(work: (db: SqlDb) => Promise<unknown>) {
    setBusy(true);
    try {
      await work(await getDb());
      await dataChanged();
    } finally {
      setBusy(false);
    }
  }
  const clockIn = () => act(async (db) => startProjectDay(db, deps, { site: site ?? settings.project_sites[0] ?? '', position: await currentPosition() }));
  // The form shows its own error, so a refused save must reach it rather than be swallowed here.
  const save = async (work: (db: SqlDb) => Promise<unknown>) => {
    await work(await getDb());
    await dataChanged();
    setLoggingMaintenance(false);
  };

  if (open) {
    const result = projectDayResult(open, settings, deps.now());
    return (
      <Card>
        <Heading>{DAY_LABELS.project}</Heading>
        <Body>
          {open.site ? `${open.site} · ` : ''}on site since {timeLabel(new Date(open.started_at ?? open.created_at))}
        </Body>
        <Text selectable style={{ color: colors.text, fontSize: 48, fontWeight: '800', fontVariant: ['tabular-nums'] }}>
          {hoursLabel(result.hours)} h
        </Text>
        {!result.onTime && <Notice tone="notice">{MESSAGES.projectLate}</Notice>}
        {result.onTime && settings.project_day_min_hours > 0 && result.hours < settings.project_day_min_hours && (
          <Body muted>A full day needs {hoursLabel(settings.project_day_min_hours)} hours on site.</Body>
        )}
        <WorkDayForm
          withHours={false}
          saveLabel="End project day"
          saveColor={colors.stop}
          onSave={(details) => save(async (db) => endProjectDay(db, deps, { position: await currentPosition(), notes: details.notes }))}
        />
      </Card>
    );
  }

  if (mark) {
    const result = mark.kind === DAY_KIND.project ? projectDayResult(mark, settings, deps.now()) : null;
    return (
      <Card>
        <Heading>Today: {DAY_LABELS[mark.kind]}</Heading>
        {result && (
          <>
            <Body>
              {result.state === 'full' ? 'Full day' : 'Half day'} · {hoursLabel(result.hours)} hours on site
            </Body>
            {result.state === 'half' && <Notice tone="notice">{result.onTime ? MESSAGES.projectTooShort : MESSAGES.projectLate}</Notice>}
          </>
        )}
        <LoggedDayDetails day={mark} />
        <TextLink label="Not right? Take it off" onPress={() => void act((db) => clearDay(db, deps, today))} />
      </Card>
    );
  }

  // A charter day needs nothing more; the other kinds stay one tap away in case plans changed.
  if (hasCharterToday && !showAll) {
    return (
      <Card>
        <Heading>Today: charter day</Heading>
        <TextLink label="Log a different kind of day" onPress={() => setShowAll(true)} />
      </Card>
    );
  }

  if (loggingMaintenance) {
    return (
      <Card>
        <Heading>Today: {DAY_LABELS.maintenance}</Heading>
        <WorkDayForm
          withHours
          saveLabel="Save maintenance day"
          saveColor={colors.brand}
          onCancel={() => setLoggingMaintenance(false)}
          onSave={(details) => save((db) => markDay(db, deps, today, DAY_KIND.maintenance, details))}
        />
      </Card>
    );
  }

  return (
    <Card>
      <Heading>What is today?</Heading>
      {settings.project_sites.length > 1 && (
        <Choice label="Project day at" options={settings.project_sites} value={site ?? settings.project_sites[0]} onChange={setSite} />
      )}
      <BigButton label={busy ? 'Saving…' : 'Start project day'} color={colors.go} onPress={() => void clockIn()} disabled={busy} size="regular" />
      {settings.project_day_latest_start !== '' && <Body muted>Arrive by {settings.project_day_latest_start} for a full day.</Body>}
      <BigButton label="Boat maintenance day" color={colors.brand} onPress={() => setLoggingMaintenance(true)} disabled={busy} size="regular" />
      <BigButton label="Day off" color={colors.textMuted} onPress={() => void act((db) => markDay(db, deps, today, DAY_KIND.off))} disabled={busy} size="regular" />
    </Card>
  );
}
