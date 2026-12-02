import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWho } from '@/components/charter-card';
import { ReadingsForm, readDrafts, type ReadingDrafts } from '@/components/readings-form';
import { Body, Card, Heading, Notice, Row, Screen } from '@/components/ui';
import { completeCharter, getCharter, recordEndReadings } from '@/core/charters';
import { READING_PHASE } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { hoursLabel } from '@/core/format';
import { ENGINE_LABELS, MESSAGES } from '@/core/messages';
import { listEngineReadings, type Engine } from '@/core/readings';
import { engineNames, getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

async function read(db: SqlDb, id: string) {
  const [charter, readings, settings] = await Promise.all([getCharter(db, id), listEngineReadings(db, id), getSettings(db)]);
  return charter ? { charter, readings, settings } : null;
}

export default function EndCharterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const [drafts, setDrafts] = useState<ReadingDrafts>({});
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
  const { charter, readings, settings } = data;
  const starts = readings.filter((reading) => reading.phase === READING_PHASE.start);
  // Read the same engines that were read at the start, even if the setting changed mid-trip.
  const engines: Engine[] = starts.length > 0 ? starts.map((reading) => reading.engine) : engineNames(settings);
  const atLeast = Object.fromEntries(starts.map((reading) => [reading.engine, reading.hours]));

  async function finish(withCustomer: boolean) {
    const ending = readDrafts(engines, drafts, atLeast);
    if (typeof ending === 'string') return setError(ending);
    setBusy(true);
    setError(null);
    try {
      const db = await getDb();
      await recordEndReadings(db, deps, id, ending);
      if (!withCustomer) await completeCharter(db, deps, id, null);
      await dataChanged();
      if (withCustomer) router.replace({ pathname: '/charter/[id]/signoff', params: { id } });
      else router.back();
    } catch {
      setError(MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Heading>{charterWho(charter)}</Heading>
        {starts.map((reading) => (
          <Row key={reading.id} label={`${ENGINE_LABELS[reading.engine]} at start`} value={hoursLabel(reading.hours)} />
        ))}
      </Card>

      <Card>
        <Heading>Engine hours back at the dock</Heading>
        <ReadingsForm engines={engines} drafts={drafts} onChange={setDrafts} />
      </Card>

      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : 'Hand to customer'} color={colors.go} onPress={() => void finish(true)} disabled={busy} />
      <Body muted>The customer rates the trip, adds a tip and signs. That locks the charter.</Body>
      <BigButton label="Finish without sign-off" color={colors.textMuted} onPress={() => void finish(false)} disabled={busy} size="regular" />
    </Screen>
  );
}
