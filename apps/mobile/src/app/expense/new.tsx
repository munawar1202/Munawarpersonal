import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWhen, charterWho } from '@/components/charter-card';
import { PhotoButton } from '@/components/photo-button';
import { Card, Choice, Field, Notice, Screen } from '@/components/ui';
import { dayBounds } from '@/core/calendar';
import { getCharter, listCharters } from '@/core/charters';
import { CHARTER_STATUS } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { addExpense } from '@/core/expenses';
import { timeLabel, titleCase } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { parseDollars } from '@/core/money';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import type { SavedPhoto } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const GENERAL = 'general';

/** The charters an expense can be put against: the one it was opened from, plus today's. */
async function read(db: SqlDb, charterId: string | undefined) {
  const [settings, today, opened] = await Promise.all([
    getSettings(db),
    listCharters(db, ...dayBounds(deps.now())),
    charterId ? getCharter(db, charterId) : null,
  ]);
  const trips = [...(opened ? [opened] : []), ...today.filter((c) => c.id !== opened?.id && c.status !== CHARTER_STATUS.cancelled)];
  return { settings, trips };
}

export default function AddExpenseScreen() {
  const { charterId } = useLocalSearchParams<{ charterId?: string }>();
  const data = useLocal((db) => read(db, charterId), [charterId]);
  const [category, setCategory] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [vendor, setVendor] = useState('');
  const [method, setMethod] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<SavedPhoto | null>(null);
  const [trip, setTrip] = useState<string>(charterId ?? GENERAL);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data) return null;
  const { settings, trips } = data;
  const tripLabel = (option: string) => {
    const charter = trips.find((c) => c.id === option);
    return charter ? `${charterWho(charter)} ${timeLabel(charterWhen(charter))}` : 'No trip (general)';
  };

  async function save() {
    const amountCents = parseDollars(amount);
    if (!category) return setError(MESSAGES.categoryRequired);
    if (amountCents === null || amountCents === 0) return setError(MESSAGES.amountRequired);
    setBusy(true);
    setError(null);
    try {
      await addExpense(await getDb(), deps, {
        category,
        amountCents,
        vendor,
        paymentMethod: method ?? '',
        notes,
        charterId: trip === GENERAL ? null : trip,
        photo,
      });
      await dataChanged();
      router.back();
    } catch {
      setError(MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Choice label="What was it for?" options={settings.expense_categories} value={category} onChange={setCategory} format={titleCase} />
        <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix="$" />
        <Field label="Where?" value={vendor} onChangeText={setVendor} placeholder="Optional" autoCapitalize="words" />
      </Card>

      <Card>
        <PhotoButton label="Photo of the receipt" photo={photo} onChange={setPhoto} />
      </Card>

      <Card>
        <Choice label="How was it paid?" options={settings.payment_methods} value={method} onChange={setMethod} />
        {trips.length > 0 && <Choice label="For which trip?" options={[...trips.map((c) => c.id), GENERAL]} value={trip} onChange={setTrip} format={tripLabel} />}
        <Field label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Optional" />
      </Card>

      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : 'Save expense'} color={colors.go} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
