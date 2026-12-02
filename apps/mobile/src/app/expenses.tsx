import { router } from 'expo-router';
import { Alert, Image, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { Body, Card, Row, Screen, TextLink } from '@/components/ui';
import { EXPENSE_LIST_DAYS } from '@/core/constants';
import { listExpenses, removeExpense } from '@/core/expenses';
import { dayLabel, timeLabel, titleCase } from '@/core/format';
import { formatCents } from '@/core/money';
import { deps, getDb } from '@/platform/database';
import { photoUri } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const DAY_MS = 86_400_000;

export default function ExpensesScreen() {
  const expenses = useLocal((db) => {
    const now = deps.now();
    return listExpenses(db, { from: new Date(now.getTime() - EXPENSE_LIST_DAYS * DAY_MS), to: new Date(now.getTime() + DAY_MS) });
  }, []);
  const total = expenses?.reduce((sum, expense) => sum + expense.amount_cents, 0) ?? 0;

  function remove(id: string, description: string) {
    Alert.alert('Remove this expense?', description, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeExpense(await getDb(), deps, id);
          await dataChanged();
        },
      },
    ]);
  }

  return (
    <Screen>
      <BigButton label="Add Expense" color={colors.brand} onPress={() => router.push('/expense/new')} size="regular" />

      <Card>
        <Row label={`Last ${EXPENSE_LIST_DAYS} days`} value={formatCents(total)} strong />
      </Card>

      {expenses?.length === 0 && <Body muted>No expenses yet.</Body>}
      {expenses?.map((expense) => {
        const spent = new Date(expense.spent_at);
        const receipt = photoUri(expense.photo_id);
        const title = [titleCase(expense.category), expense.vendor].filter(Boolean).join(' · ');
        return (
          <Card key={expense.id}>
            <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
              {receipt && <Image source={{ uri: receipt }} accessibilityLabel="Receipt photo" style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: colors.border }} />}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>{title}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 16 }}>
                  {[dayLabel(spent), timeLabel(spent), expense.payment_method, expense.charter_id ? 'on a trip' : null].filter(Boolean).join(' · ')}
                </Text>
                {expense.notes !== '' && <Text style={{ color: colors.textMuted, fontSize: 16 }}>{expense.notes}</Text>}
              </View>
              <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{formatCents(expense.amount_cents)}</Text>
            </View>
            <TextLink label="Remove" color={colors.stop} onPress={() => remove(expense.id, `${title} ${formatCents(expense.amount_cents)}`)} />
          </Card>
        );
      })}
    </Screen>
  );
}
