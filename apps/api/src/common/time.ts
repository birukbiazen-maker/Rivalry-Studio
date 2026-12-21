/** ISO-8601 week key, e.g. 2026-W51 (UTC). */
export function isoWeekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function monthKey(d = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
export const addMinutes = (d: Date, n: number) => new Date(d.getTime() + n * 60000);
