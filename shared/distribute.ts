import { dayRange, isWeekend, spanEnd, type Day } from './dates.ts';
import { hoursByDay, inRange, round, sumHours } from './logic.ts';
import type { CostCenter, Entry, EntryInput, Target } from './types.ts';

export interface TargetStatus {
  target: Target;
  /** Stunden bis einschließlich heute */
  booked: number;
  /** Schon eingetragene Stunden in der Zukunft */
  planned: number;
  /** Was bis zur Vorgabe fehlt, nie negativ */
  rest: number;
}

export function targetStatus(targets: Target[], entries: Entry[], today: Day): TargetStatus[] {
  return targets.map((target) => {
    const own = inRange(entries, target.month, spanEnd(target.month, 'month')).filter((e) => e.costCenterId === target.costCenterId);
    const booked = sumHours(own.filter((e) => e.day <= today));
    const planned = sumHours(own.filter((e) => e.day > today));
    return { target, booked, planned, rest: Math.max(0, round(target.hours - booked - planned)) };
  });
}

/** Kostenstelle, auf die Feiertage gebucht werden: die Abwesenheit mit dem Namen „Feiertag“. */
export const holidayCenter = (costCenters: CostCenter[]) =>
  costCenters.find((c) => c.active && c.category === 'Abwesenheit' && /^feiertage?$/i.test(c.name));

/** Heiligabend und Silvester sind keine Feiertage, aber selten Arbeitstage. Der Vorschlag lässt sie erst einmal frei. */
export const isHalfHoliday = (day: Day) => /-12-(24|31)$/.test(day);

export interface FreeDay {
  day: Day;
  hours: number;
}
/** Werktage des Monats, an denen noch Stunden bis zum Tagessoll fehlen. Feiertage zählen nicht. */
export function freeDays(month: Day, entries: Entry[], targetHours: number, isHoliday: (d: Day) => boolean): FreeDay[] {
  const totals = hoursByDay(inRange(entries, month, spanEnd(month, 'month')));
  return dayRange(month, spanEnd(month, 'month'))
    .filter((d) => !isWeekend(d) && !isHoliday(d))
    .map((day) => ({ day, hours: round(targetHours - (totals.get(day) ?? 0)) }))
    .filter((d) => d.hours > 0);
}

/**
 * Verteilt die offenen Stunden der Vorgaben auf die freien Tage und legt nur neue Buchungen an.
 * Jeder Tag zerfällt in Blöcke von höchstens `block` Stunden. Ein Block geht an die Vorgabe, die gemessen
 * am Monatsverlauf am weitesten zurückliegt, so wechseln sie sich ab. Ist mehr Zeit frei als nötig,
 * läuft der Leerlauf wie eine eigene Vorgabe mit, damit die Lücken nicht alle am Monatsende liegen.
 */
export function distribute(status: TargetStatus[], days: FreeDay[], block: number): EntryInput[] {
  const capacity = sumHours(days);
  const wanted = round(status.reduce((n, s) => n + s.rest, 0));
  const lanes: { target: Target | null; total: number; left: number }[] = status
    .filter((s) => s.rest > 0)
    .map((s) => ({ target: s.target, total: s.rest, left: s.rest }))
    .sort((a, b) => b.total - a.total);
  if (!lanes.length || !capacity) return [];
  if (capacity > wanted) lanes.push({ target: null, total: round(capacity - wanted), left: round(capacity - wanted) });
  const sum = Math.max(capacity, wanted);

  const result: EntryInput[] = [];
  let passed = 0;
  for (const { day, hours } of days) {
    const today = new Map<Target, EntryInput>();
    let free = hours;
    while (free > 0) {
      let room = Math.min(block, free);
      free = round(free - room);
      while (room > 0) {
        const lag = (l: (typeof lanes)[number]) => (l.total * (passed + room)) / sum - (l.total - l.left);
        const open = lanes.filter((l) => l.left > 0);
        if (!open.length) return result;
        const next = open.reduce((best, l) => (lag(l) > lag(best) + 1e-9 ? l : best));
        const h = Math.min(room, next.left);
        next.left = round(next.left - h);
        room = round(room - h);
        passed = round(passed + h);
        if (!next.target) continue;
        const e = today.get(next.target);
        if (e) e.hours = round(e.hours + h);
        else {
          const { costCenterId, location, nonChargeable } = next.target;
          const created: EntryInput = { day, hours: h, costCenterId, location, nonChargeable, comment: '' };
          today.set(next.target, created);
          result.push(created);
        }
      }
    }
  }
  return result;
}
