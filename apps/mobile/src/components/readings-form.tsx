import { View } from 'react-native';

import { PhotoButton } from '@/components/photo-button';
import { Field } from '@/components/ui';
import { ENGINE_LABELS, MESSAGES } from '@/core/messages';
import { parseHours } from '@/core/money';
import type { Engine, ReadingInput } from '@/core/readings';
import type { SavedPhoto } from '@/platform/photos';

export type ReadingDraft = { hours: string; photo: SavedPhoto | null };
export type ReadingDrafts = Partial<Record<Engine, ReadingDraft>>;

const EMPTY: ReadingDraft = { hours: '', photo: null };

/** The hour-meter reading and its photo, once per engine. */
export function ReadingsForm({ engines, drafts, onChange }: { engines: Engine[]; drafts: ReadingDrafts; onChange: (drafts: ReadingDrafts) => void }) {
  return (
    <View style={{ gap: 20 }}>
      {engines.map((engine) => {
        const draft = drafts[engine] ?? EMPTY;
        const update = (patch: Partial<ReadingDraft>) => onChange({ ...drafts, [engine]: { ...draft, ...patch } });
        return (
          <View key={engine} style={{ gap: 12 }}>
            <Field
              label={`${ENGINE_LABELS[engine]} hours`}
              value={draft.hours}
              onChangeText={(hours) => update({ hours })}
              keyboardType="decimal-pad"
              placeholder="1500.5"
            />
            <PhotoButton label="Photo of the hour meter" photo={draft.photo} onChange={(photo) => update({ photo })} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * Checks what was typed. Returns the readings ready to save, or the message to show.
 * `atLeast` holds the start readings, so an end reading lower than its start is caught.
 */
export function readDrafts(engines: Engine[], drafts: ReadingDrafts, atLeast: Partial<Record<Engine, number>> = {}): ReadingInput[] | string {
  const readings: ReadingInput[] = [];
  for (const engine of engines) {
    const draft = drafts[engine] ?? EMPTY;
    const hours = parseHours(draft.hours);
    if (hours === null) return MESSAGES.hoursRequired;
    const minimum = atLeast[engine];
    if (minimum !== undefined && hours < minimum) return MESSAGES.hoursWentBackwards;
    readings.push({ engine, hours, photo: draft.photo });
  }
  return readings;
}
