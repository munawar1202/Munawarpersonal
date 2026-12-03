import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWhen, charterWho } from '@/components/charter-card';
import { Body, Card, Choice, Field, Heading, Notice, Screen } from '@/components/ui';
import { cancelCharter, getCharter } from '@/core/charters';
import type { SqlDb } from '@/core/db';
import { longDayLabel, timeLabel } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

async function read(db: SqlDb, id: string) {
  const [charter, settings] = await Promise.all([getCharter(db, id), getSettings(db)]);
  return charter ? { charter, settings } : null;
}

/** Cancel with a reason. The charter stays on the calendar, marked cancelled, and the owner sees why. */
export default function CancelCharterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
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
  const when = charterWhen(charter);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await cancelCharter(await getDb(), deps, id, { reason: reason ?? '', note });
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
          {longDayLabel(when)} at {timeLabel(when)}
        </Body>
      </Card>
      <Card>
        <Choice label="Why is it cancelled?" options={settings.change_reasons} value={reason} onChange={setReason} />
        <Field label="Note" value={note} onChangeText={setNote} multiline placeholder="Optional" />
      </Card>
      <Body muted>If money is going back to the customer, record the refund on the charter after cancelling.</Body>
      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Cancelling…' : 'Cancel charter'} color={colors.stop} onPress={() => void cancel()} disabled={busy || !reason} size="regular" />
    </Screen>
  );
}
