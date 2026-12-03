import { useState } from 'react';
import { Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { MonthCalendar } from '@/components/month-calendar';
import { Body, Card, Choice, Field, Label, Notice, Screen, Stepper, Tap } from '@/components/ui';
import { atTime, minutesIntoDay } from '@/core/calendar';
import { createCharter, updateCharter, type CharterView } from '@/core/charters';
import { DEFAULT_START_MINUTE, MAX_PARTY_SIZE, SCHEDULE_FIRST_MINUTE, SCHEDULE_LAST_MINUTE, SCHEDULE_STEP_MINUTES } from '@/core/constants';
import { searchCustomers } from '@/core/customers';
import { dayLabel, minuteLabel, titleCase } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { centsToInput, parseDollars } from '@/core/money';
import { getSettings } from '@/core/settings';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const SLOTS: number[] = [];
for (let minute = SCHEDULE_FIRST_MINUTE; minute <= SCHEDULE_LAST_MINUTE; minute += SCHEDULE_STEP_MINUTES) SLOTS.push(minute);

/** A row that shows the current choice and opens its picker underneath when tapped. */
function Picked({ label, value, open, onToggle }: { label: string; value: string; open: boolean; onToggle: () => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <Tap
        onPress={onToggle}
        label={`${label}: ${value}. Tap to change.`}
        style={{
          minHeight: 60,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          borderRadius: 16,
          borderCurve: 'continuous',
          borderWidth: 2,
          borderColor: open ? colors.brand : colors.border,
          backgroundColor: colors.background,
        }}>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>{value}</Text>
        <Text style={{ color: colors.brand, fontSize: 18, fontWeight: '700' }}>{open ? 'Done' : 'Change'}</Text>
      </Tap>
    </View>
  );
}

/** Used both to add a charter and to change one. */
export function CharterForm({ charter, day, onSaved }: { charter?: CharterView; day?: Date; onSaved: (id: string) => void }) {
  const initial = charter?.scheduled_start ? new Date(charter.scheduled_start) : null;
  const [name, setName] = useState(charter?.customer_name ?? '');
  const [phone, setPhone] = useState(charter?.customer_phone ?? '');
  const [date, setDate] = useState(() => initial ?? day ?? deps.now());
  const [shown, setShown] = useState(() => ({ year: date.getFullYear(), month: date.getMonth() }));
  const [minute, setMinute] = useState(() => (initial ? minutesIntoDay(initial) : DEFAULT_START_MINUTE));
  const [tripType, setTripType] = useState<string | null>(charter?.trip_type || null);
  const [partySize, setPartySize] = useState(charter?.party_size ?? 2);
  const [price, setPrice] = useState(centsToInput(charter?.price_cents ?? null));
  const [notes, setNotes] = useState(charter?.notes ?? '');
  const [bookingRef, setBookingRef] = useState(charter?.booking_ref ?? '');
  const [open, setOpen] = useState<'date' | 'time' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const settings = useLocal(getSettings, []);
  const matches = useLocal((db) => searchCustomers(db, name), [name]);
  const suggestions = (matches ?? []).filter((c) => c.name !== name.trim() || c.phone !== phone.trim());
  // A time that is not on the half hour (from an imported booking, say) still has to be selectable.
  const slots = SLOTS.includes(minute) ? SLOTS : [...SLOTS, minute].sort((a, b) => a - b);
  const tripTypes = settings ? [...new Set([...settings.trip_types, ...(charter?.trip_type ? [charter.trip_type] : [])])] : [];

  async function save() {
    const priceCents = price.trim() === '' ? null : parseDollars(price);
    if (price.trim() !== '' && priceCents === null) return setError(MESSAGES.priceInvalid);
    setBusy(true);
    setError(null);
    try {
      const db = await getDb();
      const input = {
        customerName: name,
        customerPhone: phone,
        scheduledStart: atTime(date, minute),
        tripType: tripType ?? '',
        partySize,
        priceCents,
        notes,
        bookingRef,
      };
      const id = charter ? charter.id : (await createCharter(db, deps, input)).id;
      if (charter) await updateCharter(db, deps, charter.id, input);
      await dataChanged();
      onSaved(id);
    } catch {
      setError(MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        <Field label="Customer name" value={name} onChangeText={setName} placeholder="Leave empty for a walk-up" autoCapitalize="words" />
        {suggestions.length > 0 && (
          <View style={{ gap: 8 }}>
            <Label>Been out with you before?</Label>
            {suggestions.map((customer) => (
              <Tap
                key={customer.id}
                onPress={() => {
                  setName(customer.name);
                  setPhone(customer.phone);
                }}
                label={`Use ${customer.name}`}
                style={{ minHeight: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: colors.background, borderWidth: 2, borderColor: colors.border }}>
                <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
                  {customer.name}
                  {customer.phone ? `  ·  ${customer.phone}` : ''}
                </Text>
              </Tap>
            ))}
          </View>
        )}
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Optional" />
      </Card>

      {charter ? (
        <Card>
          <Label>Date and time</Label>
          <Body>
            {dayLabel(date)} at {minuteLabel(minute)}
          </Body>
          <Body muted>To move it, use Change date on the charter. It asks why, so the owner knows.</Body>
        </Card>
      ) : (
      <Card>
        <Picked label="Date" value={dayLabel(date)} open={open === 'date'} onToggle={() => setOpen(open === 'date' ? null : 'date')} />
        {open === 'date' && (
          <MonthCalendar
            year={shown.year}
            month={shown.month}
            onMonthChange={(year, month) => setShown({ year, month })}
            selected={date}
            onSelect={(picked) => {
              setDate(picked);
              setOpen(null);
            }}
          />
        )}
        <Picked label="Start time" value={minuteLabel(minute)} open={open === 'time'} onToggle={() => setOpen(open === 'time' ? null : 'time')} />
        {open === 'time' && (
          <Choice
            options={slots}
            value={minute}
            format={minuteLabel}
            onChange={(picked) => {
              setMinute(picked);
              setOpen(null);
            }}
          />
        )}
      </Card>
      )}

      <Card>
        <Choice label="Trip type" options={tripTypes} value={tripType} onChange={setTripType} format={titleCase} />
        <Stepper label="People" value={partySize} onChange={setPartySize} max={MAX_PARTY_SIZE} />
        <Field label="Trip price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" prefix="$" placeholder="Optional" />
        <Field label="Booking number (Wix)" value={bookingRef} onChangeText={setBookingRef} autoCapitalize="none" placeholder="Optional" />
        <Field label="Notes" value={notes} onChangeText={setNotes} multiline placeholder="Optional" />
      </Card>

      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : charter ? 'Save changes' : 'Save charter'} color={colors.go} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
