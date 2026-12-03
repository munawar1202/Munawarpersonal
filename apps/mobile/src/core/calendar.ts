const two = (value: number) => String(value).padStart(2, '0');

/** "2026-07-10" for the day as the phone's own clock sees it. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function fromDayKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Midnight at the start of the day, and midnight at the start of the next. */
export function dayBounds(date: Date): [Date, Date] {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return [start, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)];
}

export function monthBounds(year: number, month: number): [Date, Date] {
  return [new Date(year, month, 1), new Date(year, month + 1, 1)];
}

/** The month as rows of seven, Sunday first; days outside the month are null. */
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = Array(new Date(year, month, 1).getDay()).fill(null);
  for (let day = 1; day <= days; day++) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function atTime(day: Date, minutesFromMidnight: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutesFromMidnight);
}

export function minutesIntoDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
