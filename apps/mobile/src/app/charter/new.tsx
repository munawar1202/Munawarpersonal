import { router, useLocalSearchParams } from 'expo-router';

import { fromDayKey } from '@/core/calendar';
import { CharterForm } from '@/screens/charter-form';

export default function NewCharterScreen() {
  const { day } = useLocalSearchParams<{ day?: string }>();
  return (
    <CharterForm
      day={day ? fromDayKey(day) : undefined}
      // Straight to the new charter, so Start Charter is one tap away for a walk-up.
      onSaved={(id) => router.replace({ pathname: '/charter/[id]', params: { id } })}
    />
  );
}
