import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Image, Linking, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { StatusPill, charterWhen, charterWho } from '@/components/charter-card';
import { Body, Card, Heading, Notice, Row, Screen, TextLink } from '@/components/ui';
import { getCharter, getCompletionSignoff, listCharterEvents, restoreCharter } from '@/core/charters';
import { CHARTER_SOURCE_WIX, CHARTER_STATUS, PAYMENT_KIND, TOP_RATING } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { listExpenses } from '@/core/expenses';
import { tripMedia } from '@/core/media';
import { hoursLabel, longDayLabel, timeLabel, titleCase } from '@/core/format';
import { CHANGED_BY_LABELS, ENGINE_LABELS, EVENT_LABELS, MESSAGES, PAYMENT_LABELS } from '@/core/messages';
import { formatCents } from '@/core/money';
import { charterMoney, listPayments, removePayment } from '@/core/payments';
import { hoursUsed, listEngineReadings } from '@/core/readings';
import { deps, getDb } from '@/platform/database';
import { photoUri } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

async function readAll(db: SqlDb, id: string) {
  const charter = await getCharter(db, id);
  if (!charter) return null;
  const [money, payments, readings, expenses, signoff, events, content] = await Promise.all([
    charterMoney(db, id),
    listPayments(db, id),
    listEngineReadings(db, id),
    listExpenses(db, { charterId: id }),
    getCompletionSignoff(db, id),
    listCharterEvents(db, id),
    tripMedia(db, id),
  ]);
  return { charter, money, payments, readings, expenses, signoff, events, content };
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Keep', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export default function CharterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => readAll(db, id), [id]);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.charterGone}</Notice>
      </Screen>
    );
  }

  const { charter, money, payments, readings, expenses, signoff, events, content } = data;
  const fromWix = charter.source === CHARTER_SOURCE_WIX;
  const when = charterWhen(charter);
  const locked = charter.locked_at !== null;
  const go = (screen: 'start' | 'end' | 'signoff' | 'payment' | 'edit' | 'cancel' | 'reschedule' | 'refund' | 'content') => router.push({ pathname: `/charter/[id]/${screen}`, params: { id } });
  const change = async (work: (db: SqlDb) => Promise<void>) => {
    await work(await getDb());
    await dataChanged();
  };
  const expenseTotal = expenses.reduce((total, expense) => total + expense.amount_cents, 0);

  return (
    <Screen>
      <Card>
        <StatusPill status={charter.status} />
        <Text selectable style={{ color: colors.text, fontSize: 30, fontWeight: '800' }}>
          {charterWho(charter)}
        </Text>
        <Body>
          {longDayLabel(when)} at {timeLabel(when)}
        </Body>
        <Body muted>
          {[titleCase(charter.trip_type), charter.party_size ? `${charter.party_size} ${charter.party_size === 1 ? 'person' : 'people'}` : null]
            .filter(Boolean)
            .join(' · ')}
        </Body>
        {charter.status === CHARTER_STATUS.cancelled && (
          <Notice tone="notice">
            Cancelled{charter.cancel_reason ? `: ${charter.cancel_reason}` : ''}{charter.cancel_note ? `. ${charter.cancel_note}` : ''}
          </Notice>
        )}
        {fromWix && <Body muted>Booked on Wix{charter.booking_ref ? ` · ${charter.booking_ref}` : ''}</Body>}
        {charter.customer_phone ? (
          <TextLink label={`Call ${charter.customer_phone}`} onPress={() => void Linking.openURL(`tel:${charter.customer_phone?.replace(/[^\d+]/g, '')}`)} />
        ) : null}
        {charter.booking_ref !== '' && <Body muted>Booking {charter.booking_ref}</Body>}
        {charter.notes !== '' && <Body muted>{charter.notes}</Body>}
      </Card>

      {charter.status === CHARTER_STATUS.scheduled && <BigButton label="Start Charter" color={colors.go} onPress={() => go('start')} />}
      {charter.status === CHARTER_STATUS.inProgress && <BigButton label="End Charter" color={colors.stop} onPress={() => go('end')} />}
      {charter.status === CHARTER_STATUS.completed && !locked && (
        <BigButton label="Get customer sign-off" color={colors.go} onPress={() => go('signoff')} size="regular" />
      )}
      {locked && <Notice tone="good">Signed off by the customer and locked.</Notice>}

      {charter.status !== CHARTER_STATUS.cancelled && (
        <Card>
          <Heading>Trip photos and videos</Heading>
          <Body muted>{content.length === 0 ? 'For social media. Add some during the trip.' : `${content.length} added`}</Body>
          <BigButton label={content.length === 0 ? 'Add photos or videos' : 'See and add more'} color={colors.brand} onPress={() => go('content')} size="regular" />
        </Card>
      )}

      <Card>
        <Heading>Money</Heading>
        {money.priceCents !== null && <Row label="Trip price" value={formatCents(money.priceCents)} />}
        <Row label="Paid" value={formatCents(money.paidCents)} />
        {money.owedCents !== null && <Row label="Still owed" value={formatCents(money.owedCents)} strong />}
        {money.refundedCents > 0 && <Row label="Refunded" value={formatCents(money.refundedCents)} />}
        {money.tipCents > 0 && <Row label="Tip" value={formatCents(money.tipCents)} />}
        {payments.map((payment) => (
          <View key={payment.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                {PAYMENT_LABELS[payment.kind as keyof typeof PAYMENT_LABELS] ?? payment.kind} ·{' '}
                {payment.kind === PAYMENT_KIND.refund ? `−${formatCents(payment.amount_cents)}` : formatCents(payment.amount_cents)}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 16 }}>
                {[payment.method, timeLabel(new Date(payment.received_at)), payment.note].filter(Boolean).join(' · ')}
              </Text>
            </View>
            {payment.kind !== PAYMENT_KIND.tip && (
              <TextLink
                label="Remove"
                color={colors.stop}
                onPress={() =>
                  confirm('Remove this payment?', `${formatCents(payment.amount_cents)} by ${payment.method}`, 'Remove', () =>
                    void change((db) => removePayment(db, deps, payment.id)),
                  )
                }
              />
            )}
          </View>
        ))}
        {charter.status !== CHARTER_STATUS.cancelled && <BigButton label="Add payment" color={colors.brand} onPress={() => go('payment')} size="regular" />}
        {!fromWix && money.paidCents > 0 && <TextLink label="Record a refund" onPress={() => go('refund')} />}
      </Card>

      {events.length > 0 && (
        <Card>
          <Heading>Cancellations and moves</Heading>
          {events.map((event) => (
            <View key={event.id} style={{ gap: 2, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 }}>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                {EVENT_LABELS[event.kind]}
                {event.reason ? ` · ${event.reason}` : ''}
              </Text>
              {event.kind === 'rescheduled' && event.from_start && event.to_start && (
                <Body muted>
                  {longDayLabel(new Date(event.from_start))} {timeLabel(new Date(event.from_start))} → {longDayLabel(new Date(event.to_start))}{' '}
                  {timeLabel(new Date(event.to_start))}
                </Body>
              )}
              {event.note !== '' && <Body muted>{event.note}</Body>}
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>
                {CHANGED_BY_LABELS[event.by]} · {longDayLabel(new Date(event.at))} {timeLabel(new Date(event.at))}
              </Text>
            </View>
          ))}
        </Card>
      )}

      {readings.length > 0 && (
        <Card>
          <Heading>Engine hours</Heading>
          {hoursUsed(readings).map((engine) => (
            <View key={engine.engine} style={{ gap: 6 }}>
              {engine.engine !== 'single' && <Body muted>{ENGINE_LABELS[engine.engine]}</Body>}
              {engine.start !== null && <Row label="At start" value={hoursLabel(engine.start)} />}
              {engine.end !== null && <Row label="At end" value={hoursLabel(engine.end)} />}
              {engine.used !== null && <Row label="Hours run" value={hoursLabel(engine.used)} strong />}
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {readings.map((reading) => {
              const uri = photoUri(reading.photo_id);
              return uri ? (
                <Image key={reading.id} source={{ uri }} accessibilityLabel="Hour meter photo" style={{ width: 96, height: 96, borderRadius: 12, backgroundColor: colors.border }} />
              ) : null;
            })}
          </View>
        </Card>
      )}

      <Card>
        <Heading>Expenses for this trip</Heading>
        {expenses.length === 0 ? <Body muted>None yet.</Body> : <Row label="Total" value={formatCents(expenseTotal)} strong />}
        {expenses.map((expense) => (
          <Row key={expense.id} label={[titleCase(expense.category), expense.vendor].filter(Boolean).join(' · ')} value={formatCents(expense.amount_cents)} />
        ))}
        <BigButton
          label="Add expense"
          color={colors.brand}
          size="regular"
          onPress={() => router.push({ pathname: '/expense/new', params: { charterId: id } })}
        />
      </Card>

      {signoff && (
        <Card>
          <Heading>Customer sign-off</Heading>
          {signoff.rating !== null && (
            <Text accessibilityLabel={`${signoff.rating} out of ${TOP_RATING} stars`} style={{ color: colors.text, fontSize: 30 }}>
              {'★'.repeat(signoff.rating)}
              <Text style={{ color: colors.border }}>{'★'.repeat(TOP_RATING - signoff.rating)}</Text>
            </Text>
          )}
          {signoff.comment !== '' && <Body>“{signoff.comment}”</Body>}
          <Body muted>
            Signed by {signoff.signer_name} at {timeLabel(new Date(signoff.signed_at))}
          </Body>
        </Card>
      )}

      {fromWix && charter.status === CHARTER_STATUS.scheduled && <Notice tone="notice">{MESSAGES.changeInWix}</Notice>}

      {!locked && (
        <View style={{ gap: 4 }}>
          <TextLink label="Edit details" onPress={() => go('edit')} />
          {charter.status === CHARTER_STATUS.scheduled && !fromWix && (
            <>
              <TextLink label="Change date" onPress={() => go('reschedule')} />
              <TextLink label="Cancel this charter" color={colors.stop} onPress={() => go('cancel')} />
            </>
          )}
          {charter.status === CHARTER_STATUS.cancelled && !fromWix && (
            <TextLink label="Put back on the calendar" onPress={() => void change((db) => restoreCharter(db, deps, id))} />
          )}
        </View>
      )}
    </Screen>
  );
}
