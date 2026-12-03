import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { Card, Choice, Field, Notice, Row, Screen } from '@/components/ui';
import { PAYMENT_KIND } from '@/core/constants';
import { MESSAGES, PAYMENT_LABELS } from '@/core/messages';
import { centsToInput, formatCents, parseDollars } from '@/core/money';
import { addPayment, charterMoney } from '@/core/payments';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const KINDS = [PAYMENT_KIND.deposit, PAYMENT_KIND.balance] as const;

export default function AddPaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const money = useLocal((db) => charterMoney(db, id), [id]);
  const settings = useLocal(getSettings, []);
  const [kind, setKind] = useState<(typeof KINDS)[number] | null>(null);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!money || !settings) return null;
  // First payment on a trip is usually the deposit; after that it is the rest.
  const chosenKind = kind ?? (money.paidCents === 0 ? PAYMENT_KIND.deposit : PAYMENT_KIND.balance);
  const suggested = chosenKind === PAYMENT_KIND.balance && money.owedCents ? centsToInput(money.owedCents) : '';
  const typed = amount ?? suggested;

  async function save() {
    const amountCents = parseDollars(typed);
    if (amountCents === null || amountCents === 0) return setError(MESSAGES.amountRequired);
    if (!method) return setError(MESSAGES.methodRequired);
    setBusy(true);
    await addPayment(await getDb(), deps, { charterId: id, kind: chosenKind, amountCents, method });
    await dataChanged();
    router.back();
  }

  return (
    <Screen>
      {money.owedCents !== null && (
        <Card>
          <Row label="Trip price" value={formatCents(money.priceCents ?? 0)} />
          <Row label="Paid so far" value={formatCents(money.paidCents)} />
          <Row label="Still owed" value={formatCents(money.owedCents)} strong />
        </Card>
      )}
      <Card>
        <Choice label="What is it?" options={KINDS} value={chosenKind} onChange={setKind} format={(option) => PAYMENT_LABELS[option]} />
        <Field label="Amount" value={typed} onChangeText={setAmount} keyboardType="decimal-pad" prefix="$" />
        <Choice label="How was it paid?" options={settings.payment_methods} value={method} onChange={setMethod} />
      </Card>
      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : 'Save payment'} color={colors.go} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
