import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { PhotoButton } from '@/components/photo-button';
import { Body, Card, Choice, Field, Notice, Row, Screen } from '@/components/ui';
import type { SqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { centsToInput, formatCents, parseDollars } from '@/core/money';
import { addRefund, charterMoney } from '@/core/payments';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import type { SavedPhoto } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

async function read(db: SqlDb, id: string) {
  const [money, settings] = await Promise.all([charterMoney(db, id), getSettings(db)]);
  return { money, settings };
}

/** Records money given back to the customer. The app never sends money itself. */
export default function RefundScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<SavedPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data) return null;
  const { money, settings } = data;
  const typed = amount ?? centsToInput(money.paidCents);

  async function save() {
    const cents = parseDollars(typed);
    if (cents === null || cents === 0) return setError(MESSAGES.amountRequired);
    if (!method) return setError(MESSAGES.methodRequired);
    setBusy(true);
    setError(null);
    try {
      await addRefund(await getDb(), deps, { charterId: id, amountCents: cents, method, note, photo });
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
        <Row label="Paid so far" value={formatCents(money.paidCents)} />
      </Card>
      <Card>
        <Field label="Amount given back" value={typed} onChangeText={setAmount} keyboardType="decimal-pad" prefix="$" />
        <Choice label="How was it given back?" options={settings.payment_methods} value={method} onChange={setMethod} />
        <Field label="Why" value={note} onChangeText={setNote} placeholder="For example: weather, no fish no fee" />
      </Card>
      <Card>
        <PhotoButton label="Photo of the proof (optional)" photo={photo} onChange={setPhoto} />
      </Card>
      <Body muted>This only records the refund. Send the money back the usual way.</Body>
      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : 'Save refund'} color={colors.stop} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
