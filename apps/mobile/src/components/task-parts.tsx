import { Image, Text, View } from 'react-native';

import { Tap } from '@/components/ui';
import type { TaskStatus } from '@/core/constants';
import { dayLabel } from '@/core/format';
import { isVideo } from '@/core/media';
import { TASK_STATUS_LABELS } from '@/core/messages';
import type { Task } from '@/core/tasks';
import { colors } from '@/theme/colors';

const TILE = 104;
const PILL: Record<TaskStatus, [string, string]> = {
  waiting: [colors.notice, colors.onNotice],
  posted: [colors.good, colors.onGood],
  cant_post: [colors.danger, colors.onDanger],
};

export const dueLabel = (day: string) => dayLabel(new Date(`${day}T12:00:00`));

export function StatusPill({ status }: { status: TaskStatus }) {
  const [background, text] = PILL[status];
  return (
    <Text style={{ alignSelf: 'flex-start', backgroundColor: background, color: text, fontSize: 15, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' }}>
      {TASK_STATUS_LABELS[status]}
    </Text>
  );
}

const counted = (count: number, word: string) => (count > 0 ? `${count} ${word}${count === 1 ? '' : 's'}` : null);

/** "2 photos, 1 document", or nothing when the task has no files. */
export function filesLabel(task: Pick<Task, 'photos' | 'videos' | 'documents'>) {
  return [counted(task.photos, 'photo'), counted(task.videos, 'video'), counted(task.documents, 'document')].filter(Boolean).join(', ');
}

export function FileTile({ name, contentType, uri, label, onPress }: {
  name: string;
  contentType: string;
  /** The picture to show, once it is on the phone or its link has arrived. */
  uri?: string | null;
  label: string;
  onPress: () => void;
}) {
  const video = isVideo(contentType);
  const picture = contentType.startsWith('image/');
  const word = video ? '▶ Video' : picture ? 'Photo' : name.split('.').pop()?.toUpperCase();
  return (
    <Tap label={label} onPress={onPress} style={{ width: TILE, gap: 4 }}>
      <View style={{ width: TILE, height: TILE, borderRadius: 14, overflow: 'hidden', backgroundColor: video ? colors.brand : colors.border, alignItems: 'center', justifyContent: 'center' }}>
        {picture && uri ? (
          <Image source={{ uri }} resizeMode="cover" style={{ width: TILE, height: TILE }} />
        ) : (
          <Text style={{ color: video ? colors.onAction : colors.text, fontSize: 18, fontWeight: '800' }}>{word}</Text>
        )}
      </View>
      {!picture && <Text numberOfLines={2} style={{ color: colors.textMuted, fontSize: 14, fontWeight: '600' }}>{name}</Text>}
    </Tap>
  );
}
