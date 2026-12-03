import { atTime } from './calendar';
import { CHARTER_STATUS } from './constants';
import { STATUS_LABELS } from './messages';

export const timeLabel = (date: Date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const minuteLabel = (minutesFromMidnight: number) => timeLabel(atTime(new Date(2000, 0, 1), minutesFromMidnight));
export const dayLabel = (date: Date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
export const longDayLabel = (date: Date) => date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const monthLabel = (year: number, month: number) => new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export const titleCase = (text: string) => text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as keyof typeof STATUS_LABELS] ?? titleCase(status);
}

export function hoursLabel(hours: number): string {
  return hours.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** A charter that still needs something from the captain today. */
export const isOpen = (status: string) => status === CHARTER_STATUS.scheduled || status === CHARTER_STATUS.inProgress;
