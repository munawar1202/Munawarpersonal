import { MAX_AMOUNT_CENTS, MAX_ENGINE_HOURS } from './constants';

/** Turns what was typed ("650", "$1,250.50") into whole cents, or null if it is not an amount. */
export function parseDollars(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return cents <= MAX_AMOUNT_CENTS ? cents : null;
}

export function formatCents(cents: number): string {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** What to put back in a money box when editing: "650" or "1250.50". */
export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** Engine hour meters read to one decimal; the server stores exactly that. */
export function parseHours(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const hours = Math.round(Number(cleaned) * 10) / 10;
  return hours <= MAX_ENGINE_HOURS ? hours : null;
}
