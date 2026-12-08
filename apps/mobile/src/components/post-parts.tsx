import { Text } from 'react-native';

import type { PostStatus } from '@/core/constants';
import { dayLabel } from '@/core/format';
import { POST_STATUS_LABELS } from '@/core/messages';
import type { Post } from '@/core/posts';
import { colors } from '@/theme/colors';

const PILL: Record<PostStatus, [string, string]> = {
  waiting: [colors.notice, colors.onNotice],
  posted: [colors.good, colors.onGood],
  cant_post: [colors.danger, colors.onDanger],
};

export const postByLabel = (day: string) => dayLabel(new Date(`${day}T12:00:00`));

export function StatusPill({ status }: { status: PostStatus }) {
  const [background, text] = PILL[status];
  return (
    <Text style={{ alignSelf: 'flex-start', backgroundColor: background, color: text, fontSize: 15, fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' }}>
      {POST_STATUS_LABELS[status]}
    </Text>
  );
}

export function filesLabel(post: Pick<Post, 'photos' | 'videos'>) {
  const parts = [post.photos && `${post.photos} ${post.photos === 1 ? 'photo' : 'photos'}`, post.videos && `${post.videos} ${post.videos === 1 ? 'video' : 'videos'}`];
  return parts.filter(Boolean).join(' and ') || 'No files yet';
}
