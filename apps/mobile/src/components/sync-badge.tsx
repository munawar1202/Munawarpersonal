import { Text, View } from 'react-native';

import { MESSAGES, needsAttention, waitingToSync } from '@/core/messages';
import { useAppState } from '@/state/app-store';
import { colors } from '@/theme/colors';

/** The small always-visible answer to "is my data safe and has it reached the office?" */
export function SyncBadge() {
  const { sync, lockedOut } = useAppState();

  let text: string = MESSAGES.syncAllDone;
  let background: string = colors.good;
  let color: string = colors.onGood;

  if (lockedOut) {
    [text, background, color] = [MESSAGES.lockedOut, colors.danger, colors.onDanger];
  } else if (sync.failed > 0) {
    [text, background, color] = [needsAttention(sync.failed), colors.danger, colors.onDanger];
  } else if (sync.pending > 0) {
    const waiting = waitingToSync(sync.pending);
    text = sync.syncing ? `${MESSAGES.syncWorking} ${waiting}` : sync.error ? `${waiting}. ${MESSAGES.syncOffline}` : waiting;
    [background, color] = [colors.notice, colors.onNotice];
  } else if (sync.syncing) {
    text = MESSAGES.syncWorking;
  }

  return (
    <View
      accessibilityRole="text"
      style={{ backgroundColor: background, borderRadius: 16, borderCurve: 'continuous', paddingVertical: 12, paddingHorizontal: 16 }}>
      <Text style={{ color, fontSize: 16, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}
