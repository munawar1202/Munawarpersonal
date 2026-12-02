import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWhen, charterWho } from '@/components/charter-card';
import { PhotoButton } from '@/components/photo-button';
import { Card, Choice, Field, Notice, Screen } from '@/components/ui';
import { dayBounds, dayKey } from '@/core/calendar';
import { getCharter, listCharters } from '@/core/charters';
import { CHARTER_STATUS, PAID_BY } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { addExpense, expenseChecks, expenseGroups } from '@/core/expenses';
import { timeLabel, titleCase } from '@/core/format';
import { DAY_LABELS, MESSAGES, PAID_BY_LABELS } from '@/core/messages';
import { parseDollars } from '@/core/money';
import { getSettings } from '@/core/settings';
import { getWorkDay } from '@/core/workdays';
import { deps, getDb } from '@/platform/database';
import type { SavedPhoto } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const GENERAL = 'general';

/** What an expense can be put against: the charter it was opened from, today's charters, and today itself. */
async function read(db: SqlDb, charterId: string | undefined) {
  const [settings, today, opened, workDay] = await Promise.all([
    getSettings(db),
    listCharters(db, ...dayBounds(deps.now())),
    charterId ? getCharter(db, charterId) : null,
    getWorkDay(db, dayKey(deps.now())),
  ]);
  const trips = [...(opened ? [opened] : []), ...today.filter((c) => c.id !== opened?.id && c.status !== CHARTER_STATUS.cancelled)];
  return { settings, trips, workDay };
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
  const [estimate, setEstimate] = useState<SavedPhoto | null>(null);
  const [against, setAgainst] = useState<string | null>(charterId ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data) return null;
  const { settings, trips, workDay } = data;
  const amountCents = parseDollars(amount);
  const checks = category ? expenseChecks(settings, category, amountCents ?? 0) : null;
  // By default an expense goes against today's maintenance or project day if there is one.
  const chosen = against ?? workDay?.id ?? GENERAL;
  const options = [...trips.map((c) => c.id), ...(workDay ? [workDay.id] : []), GENERAL];
  const label = (option: string) => {
    const charter = trips.find((c) => c.id === option);
    if (charter) return `${charterWho(charter)} ${timeLabel(charterWhen(charter))}`;
    return option === workDay?.id ? `Today: ${DAY_LABELS[workDay.kind]}` : 'Nothing in particular';
  };

  async function save() {
    if (!category || !checks) return setError(MESSAGES.categoryRequired);
    if (amountCents === null || amountCents === 0) return setError(MESSAGES.amountRequired);
    if (checks.needsApproval && !estimate) return setError(MESSAGES.estimateRequired);
    setBusy(true);
    setError(null);
    try {
      await addExpense(await getDb(), deps, {
        category,
        amountCents,
        vendor,
        paymentMethod: method ?? '',
        notes,
        charterId: trips.some((c) => c.id === chosen) ? chosen : null,
        workDayId: chosen === workDay?.id ? chosen : null,
        photo,
        paidBy: checks.paidBy,
        needsApproval: checks.needsApproval,
        estimate: checks.needsApproval ? estimate : null,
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
        {expenseGroups(settings).map((group) => (
          <Choice key={group.paidBy} label={PAID_BY_LABELS[group.paidBy]} options={group.categories} value={category} onChange={setCategory} format={titleCase} />
        ))}
        <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix="$" />
        <Field label="Where?" value={vendor} onChangeText={setVendor} placeholder="Optional" autoCapitalize="words" />
        {checks?.paidBy === PAID_BY.captain && <Notice tone="notice">{MESSAGES.captainPays}</Notice>}
      </Card>

      {checks?.needsApproval && (
        <Card>
          <Notice tone="notice">{MESSAGES.needsApproval}</Notice>
          <PhotoButton label="Photo of the estimate" photo={estimate} onChange={setEstimate} />
        </Card>
      )}

      <Card>
        <PhotoButton label="Photo of the receipt" photo={photo} onChange={setPhoto} />
        {checks?.receiptRequired && !photo && <Notice tone="notice">{MESSAGES.receiptMissing}</Notice>}
      </Card>

      <Card>
        <Choice label="How was it paid?" options={settings.payment_methods} value={method} onChange={setMethod} />
        {options.length > 1 && <Choice label="What was it for?" options={options} value={chosen} onChange={setAgainst} format={label} />}
        <Field label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Optional" />
      </Card>

      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : 'Save expense'} color={colors.go} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
