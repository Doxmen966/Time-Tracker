/** Tage werden überall als "YYYY-MM-DD" geführt und in UTC gerechnet, damit die Sommerzeit nicht stört. */
export type Day = string;

const MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

export const toUtc = (day: Day) => new Date(`${day}T00:00:00Z`);
export const fromUtc = (d: Date): Day => d.toISOString().slice(0, 10);
export const addDays = (day: Day, n: number): Day => fromUtc(new Date(toUtc(day).getTime() + n * MS));
export const diffDays = (a: Day, b: Day) => Math.round((toUtc(a).getTime() - toUtc(b).getTime()) / MS);

/** 0 = Montag … 6 = Sonntag */
export const weekday = (day: Day) => (toUtc(day).getUTCDay() + 6) % 7;

export function isDay(s: unknown): s is Day {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toUtc(s);
  return !Number.isNaN(d.getTime()) && fromUtc(d) === s;
}

/** Heutiger Tag in der Zeitzone des Geräts */
export const localDay = (now: Date): Day => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export type Span = 'week' | 'month' | 'quarter' | 'year';

export function spanStart(day: Day, span: Span): Day {
  if (span === 'week') return addDays(day, -weekday(day));
  if (span === 'month') return `${day.slice(0, 7)}-01`;
  if (span === 'quarter') return `${day.slice(0, 4)}-${pad(Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1)}-01`;
  return `${day.slice(0, 4)}-01-01`;
}

/** Beginn des Zeitraums, der n Zeiträume vor (n < 0) oder nach dem von `day` liegt. */
export function shiftSpan(day: Day, span: Span, n: number): Day {
  const start = spanStart(day, span);
  if (span === 'week') return addDays(start, 7 * n);
  const d = toUtc(start);
  d.setUTCMonth(d.getUTCMonth() + n * { month: 1, quarter: 3, year: 12 }[span]);
  return fromUtc(d);
}

export const spanEnd = (day: Day, span: Span): Day => addDays(shiftSpan(day, span, 1), -1);

export function dayRange(from: Day, to: Day): Day[] {
  const n = diffDays(to, from);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(from, i));
}

export function isoWeek(day: Day): number {
  const thursday = addDays(spanStart(day, 'week'), 3);
  return 1 + Math.floor(diffDays(thursday, `${thursday.slice(0, 4)}-01-01`) / 7);
}

export function formatDay(day: Day, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('de-DE', { ...opts, timeZone: 'UTC' }).format(toUtc(day));
}

export const isWeekend = (day: Day) => weekday(day) >= 5;

export function spanLabel(day: Day, span: Span): string {
  const start = spanStart(day, span);
  if (span === 'week') {
    const end = addDays(start, 6);
    const from = formatDay(start, start.slice(0, 7) === end.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
    return `KW ${isoWeek(start)}, ${from.replace(/\.?$/, '.')} bis ${formatDay(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  if (span === 'month') return formatDay(start, { month: 'long', year: 'numeric' });
  if (span === 'quarter') return `${Math.floor(Number(start.slice(5, 7)) / 3) + 1}. Quartal ${start.slice(0, 4)}`;
  return start.slice(0, 4);
}

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
