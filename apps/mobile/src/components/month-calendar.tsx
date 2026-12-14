import { Text, View } from 'react-native';

import { Tap } from '@/components/ui';
import { dayKey, monthGrid } from '@/core/calendar';
import { longDayLabel, monthLabel } from '@/core/format';
import { colors } from '@/theme/colors';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

type Props = {
  year: number;
  month: number;
  onMonthChange: (year: number, month: number) => void;
  selected: Date | null;
  onSelect: (day: Date) => void;
  /** Coloured dots per day ("2026-07-10"): one for charters, one for the kind of work day. */
  marks?: Map<string, string[]>;
};

export function MonthCalendar({ year, month, onMonthChange, selected, onSelect, marks }: Props) {
  const today = dayKey(new Date());
  const chosen = selected && dayKey(selected);
  const step = (by: number) => {
    const target = new Date(year, month + by, 1);
    onMonthChange(target.getFullYear(), target.getMonth());
  };
  const arrow = {
    width: 56,
    height: 52,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Tap onPress={() => step(-1)} label="Previous month" style={arrow}>
          <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800' }}>‹</Text>
        </Tap>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>
          {monthLabel(year, month)}
        </Text>
        <Tap onPress={() => step(1)} label="Next month" style={arrow}>
          <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800' }}>›</Text>
        </Tap>
      </View>

      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((weekday, index) => (
          <Text key={index} style={{ flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: 14, fontWeight: '700' }}>
            {weekday}
          </Text>
        ))}
      </View>

      {monthGrid(year, month).map((week, row) => (
        <View key={row} style={{ flexDirection: 'row' }}>
          {week.map((day, column) => {
            if (!day) return <View key={column} style={{ flex: 1 }} />;
            const key = dayKey(day);
            const isChosen = key === chosen;
            return (
              <View key={column} style={{ flex: 1, alignItems: 'center' }}>
                <Tap
                  onPress={() => onSelect(day)}
                  label={longDayLabel(day)}
                  style={{
                    width: 46,
                    height: 50,
                    borderRadius: 14,
                    borderCurve: 'continuous',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isChosen ? colors.brand : colors.background,
                    borderWidth: 2,
                    borderColor: isChosen ? colors.brand : key === today ? colors.text : colors.background,
                  }}>
                  <Text style={{ color: isChosen ? colors.onAction : colors.text, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                    {day.getDate()}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 3, height: 6, marginTop: 2 }}>
                    {(marks?.get(key) ?? []).map((color, index) => (
                      <View
                        key={index}
                        style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color, borderWidth: isChosen ? 1 : 0, borderColor: colors.onAction }}
                      />
                    ))}
                  </View>
                </Tap>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
