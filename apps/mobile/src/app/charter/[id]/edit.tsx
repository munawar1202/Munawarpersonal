import { router, useLocalSearchParams } from 'expo-router';

import { Notice, Screen } from '@/components/ui';
import { getCharter } from '@/core/charters';
import { MESSAGES } from '@/core/messages';
import { CharterForm } from '@/screens/charter-form';
import { useLocal } from '@/state/use-local';

export default function EditCharterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const charter = useLocal((db) => getCharter(db, id), [id]);

  if (charter === undefined) return null;
  if (charter === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.charterGone}</Notice>
      </Screen>
    );
  }
  return <CharterForm charter={charter} onSaved={() => router.back()} />;
}
