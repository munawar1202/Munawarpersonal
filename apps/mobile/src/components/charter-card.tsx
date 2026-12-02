import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Tap } from '@/components/ui';
import type { CharterView } from '@/core/charters';
import { CHARTER_STATUS } from '@/core/constants';
import { dayLabel, statusLabel, timeLabel, titleCase } from '@/core/format';
import { colors } from '@/theme/colors';

export const charterWhen = (charter: CharterView) => new Date(charter.scheduled_start ?? charter.actual_start ?? charter.created_at);
export const charterWho = (charter: CharterView) => charter.customer_name ?? 'Walk-up';

export function StatusPill({ status }: { status: string }) {
  const [background, color] =
    status === CHARTER_STATUS.inProgress
      ? [colors.notice, colors.onNotice]
      : status === CHARTER_STATUS.completed
        ? [colors.good, colors.onGood]
        : status === CHARTER_STATUS.cancelled
          ? [colors.danger, colors.onDanger]
          : [colors.background, colors.text];
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 10 }}>
      <Text style={{ color, fontSize: 14, fontWeight: '800' }}>{statusLabel(status)}</Text>
    </View>
  );
}

/** One charter in a list. Tapping it opens the charter. */
export function CharterCard({ charter, showDay = false }: { charter: CharterView; showDay?: boolean }) {
  const when = charterWhen(charter);
  const details = [titleCase(charter.trip_type), charter.party_size ? `${charter.party_size} ${charter.party_size === 1 ? 'person' : 'people'}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Tap
      onPress={() => router.push({ pathname: '/charter/[id]', params: { id: charter.id } })}
      label={`${charterWho(charter)}, ${timeLabel(when)}`}
      style={{ backgroundColor: colors.surface, borderRadius: 20, borderCurve: 'continuous', padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <View style={{ minWidth: 84 }}>
        {showDay && <Text style={{ color: colors.textMuted, fontSize: 14, fontWeight: '700' }}>{dayLabel(when)}</Text>}
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{timeLabel(when)}</Text>
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text numberOfLines={1} style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>
          {charterWho(charter)}
        </Text>
        {details !== '' && <Text style={{ color: colors.textMuted, fontSize: 16 }}>{details}</Text>}
        <StatusPill status={charter.status} />
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 28, fontWeight: '700' }}>›</Text>
    </Tap>
  );
}
