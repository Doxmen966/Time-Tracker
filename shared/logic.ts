import { dayRange, isWeekend, type Day } from './dates.ts';
import { HOURS_PER_DAY, type CostCenter, type Entry, type EntryInput } from './types.ts';

/** Rundet auf Hundertstel, damit sich beim Summieren keine Rechenreste zeigen. */
export const round = (n: number) => Math.round(n * 100) / 100;
export const sumHours = (list: { hours: number }[]) => round(list.reduce((s, e) => s + e.hours, 0));
export const formatNumber = (n: number, digits = 2) => n.toLocaleString('de-DE', { maximumFractionDigits: digits });
export const formatPt = (hours: number) => `${formatNumber(hours / HOURS_PER_DAY)} PT`;

export function hoursByDay(entries: { day: Day; hours: number }[]): Map<Day, number> {
  const m = new Map<Day, number>();
  for (const e of entries) m.set(e.day, round((m.get(e.day) ?? 0) + e.hours));
  return m;
}

export const byId = (costCenters: CostCenter[]) => new Map(costCenters.map((c) => [c.id, c]));

/** Werktage von der ersten Buchung bis `today`, an denen noch Stunden fehlen. Neueste zuerst. */
export function openDays(entries: Entry[], today: Day, target: number): { day: Day; missing: number }[] {
  if (!entries.length) return [];
  const first = entries.reduce((d, e) => (e.day < d ? e.day : d), entries[0].day);
  const totals = hoursByDay(entries);
  return dayRange(first, today)
    .filter((d) => !isWeekend(d) && (totals.get(d) ?? 0) < target)
    .map((day) => ({ day, missing: round(target - (totals.get(day) ?? 0)) }))
    .reverse();
}

/**
 * Der letzte Arbeitstag vor `day` als Vorlage. Abwesenheiten zählen nicht, sonst würde nach dem
 * Urlaub noch einmal Urlaub vorgeschlagen. Kommentare gehören zum alten Tag und bleiben weg.
 */
export function repeatSuggestion(entries: Entry[], costCenters: CostCenter[], day: Day): { from: Day; entries: EntryInput[] } | null {
  const cc = byId(costCenters);
  const usable = entries.filter((e) => {
    const c = cc.get(e.costCenterId);
    return e.day < day && c?.active && c.category !== 'Abwesenheit';
  });
  if (!usable.length) return null;
  const from = usable.reduce((d, e) => (e.day > d ? e.day : d), '');
  return {
    from,
    entries: usable
      .filter((e) => e.day === from)
      .map((e) => ({ day, hours: e.hours, costCenterId: e.costCenterId, location: e.location, nonChargeable: e.nonChargeable, comment: '' })),
  };
}

/** Kostenstellen nach letzter Nutzung bis `day`, inaktive ausgenommen */
export function recentCostCenters(entries: Entry[], costCenters: CostCenter[], day: Day): CostCenter[] {
  const last = new Map<number, Day>();
  for (const e of entries) if (e.day <= day && e.day > (last.get(e.costCenterId) ?? '')) last.set(e.costCenterId, e.day);
  return costCenters
    .filter((c) => c.active && last.has(c.id))
    .sort((a, b) => last.get(b.id)!.localeCompare(last.get(a.id)!) || a.name.localeCompare(b.name, 'de'));
}

// --- Tabelle ----------------------------------------------------------------

export interface RowKey {
  costCenterId: number;
  location: string;
  nonChargeable: boolean;
}
export interface GridRow extends RowKey {
  key: string;
  cells: Map<Day, Entry[]>;
  total: number;
}
export const rowKey = (r: RowKey) => `${r.costCenterId}|${r.nonChargeable ? 1 : 0}|${r.location}`;

/** Zeilen: Kostenstelle × Ort (und Non Chargeable getrennt). `extra` sind noch leere Zeilen. */
export function gridRows(entries: Entry[], costCenters: CostCenter[], extra: RowKey[] = []): GridRow[] {
  const rows = new Map<string, GridRow>();
  const row = (k: RowKey) => {
    const key = rowKey(k);
    let r = rows.get(key);
    if (!r) {
      r = { key, costCenterId: k.costCenterId, location: k.location, nonChargeable: k.nonChargeable, cells: new Map(), total: 0 };
      rows.set(key, r);
    }
    return r;
  };
  for (const e of entries) {
    const r = row(e);
    r.cells.set(e.day, [...(r.cells.get(e.day) ?? []), e]);
    r.total = round(r.total + e.hours);
  }
  extra.forEach(row);
  const cc = byId(costCenters);
  const name = (r: GridRow) => cc.get(r.costCenterId)?.name ?? '';
  return [...rows.values()].sort(
    (a, b) => name(a).localeCompare(name(b), 'de') || a.location.localeCompare(b.location, 'de') || Number(a.nonChargeable) - Number(b.nonChargeable),
  );
}

export interface FillOptions {
  from: Day;
  to: Day;
  /** 0 = Montag … 6 = Sonntag */
  weekdays: number[];
  skipBooked: boolean;
  /** Feiertage, die frei bleiben */
  isHoliday?: (d: Day) => boolean;
}
/** Tage, die „Zeitraum füllen“ bucht, und wie viele wegen vorhandener Buchungen ausgelassen werden. */
export function fillDays(o: FillOptions, entries: Entry[], weekdayOf: (d: Day) => number): { days: Day[]; skipped: number } {
  const booked = new Set(entries.map((e) => e.day));
  const wanted = dayRange(o.from, o.to).filter((d) => o.weekdays.includes(weekdayOf(d)) && !o.isHoliday?.(d));
  const days = o.skipBooked ? wanted.filter((d) => !booked.has(d)) : wanted;
  return { days, skipped: wanted.length - days.length };
}

// --- Auswertung -------------------------------------------------------------

export interface BudgetStatus {
  costCenter: CostCenter;
  /** Tage bis einschließlich heute */
  booked: number;
  /** Schon eingetragene Tage in der Zukunft */
  planned: number;
  rest: number;
}
export function budgets(entries: Entry[], costCenters: CostCenter[], today: Day): BudgetStatus[] {
  return costCenters
    .filter((c) => c.active && c.budgetDays)
    .map((costCenter) => {
      const own = entries.filter(
        (e) =>
          e.costCenterId === costCenter.id &&
          (!costCenter.budgetFrom || e.day >= costCenter.budgetFrom) &&
          (!costCenter.budgetTo || e.day <= costCenter.budgetTo),
      );
      const booked = sumHours(own.filter((e) => e.day <= today)) / HOURS_PER_DAY;
      const planned = sumHours(own.filter((e) => e.day > today)) / HOURS_PER_DAY;
      return { costCenter, booked, planned, rest: round(costCenter.budgetDays! - booked - planned) };
    });
}

export const inRange = <T extends { day: Day }>(list: T[], from: Day, to: Day) => list.filter((e) => e.day >= from && e.day <= to);
