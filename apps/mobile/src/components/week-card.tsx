import { Card, Heading, Notice, Row } from '@/components/ui';
import { dayKey } from '@/core/calendar';
import type { SqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { getSettings } from '@/core/settings';
import { weekSummary } from '@/core/workdays';
import { deps } from '@/platform/database';
import { useLocal } from '@/state/use-local';

const half = (count: number) => (count === 0 ? '' : ` + ${count} half`);

/** Monday to Sunday: what is booked, what is due, what is done. Counts only; money stays in the back office. */
export function WeekCard() {
  const week = useLocal(async (db: SqlDb) => weekSummary(db, await getSettings(db), deps.now()), [dayKey(deps.now())]);
  if (!week) return null;

  return (
    <Card>
      <Heading>This week</Heading>
      <Row label="Charters booked" value={String(week.chartersBooked)} />
      <Row label="Charters completed" value={String(week.chartersCompleted)} />
      <Row
        label="Project days"
        value={`${week.projectFull}${half(week.projectHalf)}${week.projectDaysDue === null ? '' : ` of ${week.projectDaysDue} due`}`}
      />
      <Row label="Days off" value={week.offDaysAllowed > 0 ? `${week.offDaysUsed} of ${week.offDaysAllowed}` : String(week.offDaysUsed)} />
      <Row
        label="Maintenance days this month"
        value={week.maintenanceAllowed > 0 ? `${week.maintenanceUsed} of ${week.maintenanceAllowed}` : String(week.maintenanceUsed)}
      />
      {week.maintenanceAllowed > 0 && week.maintenanceUsed > week.maintenanceAllowed && <Notice tone="notice">{MESSAGES.maintenanceOverLimit}</Notice>}
    </Card>
  );
}
