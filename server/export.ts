import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/node';
import { WEEKDAYS, dayRange, formatDay, isWeekend, isoWeek, toUtc, weekday, type Day } from '../shared/dates.ts';
import { byId, gridRows, hoursByDay, inRange, round, sumHours } from '../shared/logic.ts';
import { HOURS_PER_DAY, type CostCenter, type Entry } from '../shared/types.ts';

const HEAD = ['Datum', 'Tag', 'KW', 'Stunden', 'PT', 'Kostenstelle', 'Kategorie', 'Kunde', 'Ort', 'Non Chargeable', 'Kommentar'];

/** Excel würde Text, der so beginnt, beim Öffnen einer CSV als Formel ausführen. */
const quote = (s: string) => {
  const safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const decimal = (n: number) => String(round(n)).replace('.', ',');

/** CSV für deutsches Excel: Semikolon als Trenner, Dezimalkomma, UTF-8 mit BOM. */
export function toCsv(entries: Entry[], costCenters: CostCenter[]): string {
  const cc = byId(costCenters);
  const rows = entries.map((e) => {
    const c = cc.get(e.costCenterId)!;
    return [
      e.day, WEEKDAYS[weekday(e.day)], String(isoWeek(e.day)), decimal(e.hours), String(e.hours / HOURS_PER_DAY).replace('.', ','),
      c.name, c.category, c.customer, e.location, e.nonChargeable ? 'ja' : 'nein', e.comment,
    ];
  });
  return '\uFEFF' + [HEAD, ...rows].map((r) => r.map(quote).join(';')).join('\r\n') + '\r\n';
}

const bold = (value: string | number, extra: object = {}): Cell => ({ value, fontWeight: 'bold', ...extra }) as Cell;
const SHADE = '#EEF0F3';

/** Mappe mit einem Blatt „Buchungen“ und je Monat einem Timesheet (Kostenstelle × Ort, Tage als Spalten). */
export async function toXlsx(entries: Entry[], costCenters: CostCenter[]): Promise<Buffer> {
  const cc = byId(costCenters);
  const listRows: Row[] = [
    HEAD.map((h) => bold(h, { backgroundColor: SHADE })),
    ...entries.map((e): Row => {
      const c = cc.get(e.costCenterId)!;
      return [
        { value: toUtc(e.day), type: Date, format: 'dd.mm.yyyy' },
        WEEKDAYS[weekday(e.day)], isoWeek(e.day), e.hours, e.hours / HOURS_PER_DAY,
        c.name, c.category, c.customer, e.location, e.nonChargeable ? 'ja' : 'nein', e.comment,
      ].map((v) => (typeof v === 'string' ? { value: v, type: String } : v)) as Row;
    }),
  ];
  const months = [...new Set(entries.map((e) => e.day.slice(0, 7)))].reverse();
  const buffer = await writeXlsxFile([
    { sheet: 'Buchungen', data: listRows, stickyRowsCount: 1, columns: [12, 6, 6, 9, 7, 34, 14, 16, 16, 16, 50].map((width) => ({ width })) },
    ...months.map((m) => {
      const first = `${m}-01`;
      const days = dayRange(first, `${m}-31`).filter((d) => d.startsWith(m));
      return {
        sheet: m, data: timesheet(inRange(entries, days[0], days.at(-1)!), costCenters, days),
        stickyRowsCount: 2, stickyColumnsCount: 3,
        columns: [34, 16, 6, ...days.map(() => 4.5), 8, 8].map((width) => ({ width })),
      };
    }),
  ]).toBuffer();
  return buffer;
}

function timesheet(entries: Entry[], costCenters: CostCenter[], days: Day[]): Row[] {
  const cc = byId(costCenters);
  const totals = hoursByDay(entries);
  const shade = (d: Day) => (isWeekend(d) ? { backgroundColor: SHADE } : {});
  const total = sumHours(entries);
  return [
    [bold(formatDay(days[0], { month: 'long', year: 'numeric' })), null, null, ...days.map((d) => ({ value: WEEKDAYS[weekday(d)], align: 'center' as const, ...shade(d) }))],
    [bold('Kostenstelle'), bold('Ort'), bold('NC'), ...days.map((d) => bold(Number(d.slice(8)), { align: 'center', ...shade(d) })), bold('Σ h'), bold('PT')],
    ...gridRows(entries, costCenters).map((r): Row => [
      { value: cc.get(r.costCenterId)!.name, type: String },
      { value: r.location, type: String },
      r.nonChargeable ? 'ja' : null,
      ...days.map((d): Cell => {
        const list = r.cells.get(d);
        return (list ? { value: sumHours(list), ...shade(d) } : isWeekend(d) ? { value: undefined, ...shade(d) } : null) as Cell;
      }),
      bold(r.total),
      r.total / HOURS_PER_DAY,
    ]),
    [bold('Σ Tag'), null, null, ...days.map((d) => bold(totals.get(d) ?? 0, shade(d))), bold(total), bold(total / HOURS_PER_DAY)],
  ];
}
