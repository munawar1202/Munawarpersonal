import { useState } from 'react';
import { View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { Body, Field, Notice, Stepper, TextLink } from '@/components/ui';
import { DAY_KIND, MAX_WORK_HOURS, WORK_HOURS_STEP } from '@/core/constants';
import { hoursLabel } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { dayHours, missingNotes, updateDayDetails, type DayDetails, type WorkDay } from '@/core/workdays';
import { deps, getDb } from '@/platform/database';
import { dataChanged } from '@/state/app-store';
import { colors } from '@/theme/colors';

const START_HOURS = 2;

/**
 * "What did you do?" and, for a maintenance day, how many hours. Nothing saves until both are filled
 * in; the rules themselves live in core/workdays, this only shows their message.
 */
export function WorkDayForm({
  withHours,
  initial,
  saveLabel,
  saveColor = colors.go,
  onSave,
  onCancel,
}: {
  withHours: boolean;
  initial?: { notes: string; hours: number | null };
  saveLabel: string;
  saveColor?: string;
  onSave: (details: DayDetails) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [hours, setHours] = useState(initial?.hours ?? START_HOURS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!notes.trim()) return setError(MESSAGES.workNotesRequired);
    setBusy(true);
    setError(null);
    try {
      await onSave({ notes, hours });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <Field label="What did you do?" value={notes} onChangeText={setNotes} multiline placeholder="For example: changed the engine oil, cleaned the hull" />
      {withHours && (
        <Stepper label="Hours" value={hours} onChange={setHours} min={WORK_HOURS_STEP} max={MAX_WORK_HOURS} step={WORK_HOURS_STEP} format={hoursLabel} />
      )}
      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Saving…' : saveLabel} color={saveColor} onPress={() => void save()} disabled={busy} size="regular" />
      {onCancel && !busy && <TextLink label="Cancel" color={colors.textMuted} onPress={onCancel} />}
    </View>
  );
}

/** What was written for a logged day, its hours, and a way to fix them. Nothing for a day off. */
export function LoggedDayDetails({ day }: { day: WorkDay }) {
  const [editing, setEditing] = useState(false);
  if (day.kind === DAY_KIND.off) return null;
  // A running project day gets its notes when it ends.
  if (day.kind === DAY_KIND.project && !day.ended_at) return null;
  const hours = dayHours(day);
  const withHours = day.kind === DAY_KIND.maintenance;

  if (editing) {
    return (
      <WorkDayForm
        withHours={withHours}
        initial={{ notes: day.notes, hours: day.hours }}
        saveLabel="Save"
        onCancel={() => setEditing(false)}
        onSave={async (details) => {
          await updateDayDetails(await getDb(), deps, day.id, details);
          await dataChanged();
          setEditing(false);
        }}
      />
    );
  }

  return (
    <View style={{ gap: 8 }}>
      {missingNotes(day) ? <Notice tone="notice">{MESSAGES.workNotesMissing}</Notice> : <Body>{day.notes}</Body>}
      {hours !== null && withHours && <Body muted>{hoursLabel(hours)} hours</Body>}
      <TextLink label={missingNotes(day) ? 'Write what you did' : 'Change what you wrote'} onPress={() => setEditing(true)} />
    </View>
  );
}
