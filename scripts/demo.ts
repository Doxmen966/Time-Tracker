/**
 * Startet die App mit erfundenen Beispieldaten, ohne die echten Daten anzufassen.
 *   npm run build && npm run demo      Passwort: demo1234
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, dayRange, isWeekend, localDay, shiftSpan, weekday } from '../shared/dates.ts';
import { holidayName } from '../shared/holidays.ts';
import { NO_LOCATION, type CostCenterInput, type EntryInput } from '../shared/types.ts';
import { Db } from '../server/db.ts';

const dir = mkdtempSync(join(tmpdir(), 'time-tracker-demo-'));
const db = new Db(join(dir, 'zeiten.db'));
const today = localDay(new Date());

const center = (name: string, customer: string, category: CostCenterInput['category'], budgetDays: number | null = null) =>
  db.createCostCenter({ name, customer, category, budgetDays, budgetFrom: null, budgetTo: null, active: true });
const shop = center('MUS012 Webshop', 'Muster AG', 'Projekt', 120);
const app = center('MUS015 Lager-App', 'Muster AG', 'Projekt', 40);
const migration = center('BSP003 Datenmigration', 'Beispiel GmbH', 'Projekt', 60);
const team = center('100 Teammeeting', 'Intern', 'Intern');
const training = center('200 Weiterbildung', 'Intern', 'Intern');
const vacation = center('Urlaub', 'Intern', 'Abwesenheit');
const holiday = center('Feiertag', 'Intern', 'Abwesenheit');
const sick = center('Krank', 'Intern', 'Abwesenheit');

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const create: EntryInput[] = [];
const book = (day: string, hours: number, costCenterId: number, location: string, comment = '') =>
  create.push({ day, hours, costCenterId, location, nonChargeable: false, comment });

for (const day of dayRange(addDays(today, -330), addDays(today, -1))) {
  if (isWeekend(day) || day === addDays(today, -6)) continue;
  const month = Number(day.slice(5, 7));
  const place = weekday(day) === 2 ? 'Kunde' : rnd() < 0.75 ? 'Home-Office' : 'Büro';
  if (holidayName(day, 'NW')) book(day, 8, holiday, NO_LOCATION);
  else if (month === 8 && Number(day.slice(8)) < 17) book(day, 8, vacation, NO_LOCATION);
  else if (rnd() < 0.03) book(day, 8, sick, NO_LOCATION);
  else if (rnd() < 0.08) book(day, 8, training, 'Büro', 'Schulung');
  else {
    const main = month % 3 === 0 ? migration : shop;
    if (weekday(day) === 0) {
      book(day, 2, team, 'Home-Office');
      book(day, 6, main, 'Home-Office');
    } else if (rnd() < 0.3) {
      book(day, 4, main, place);
      book(day, 4, app, place, 'Scanner-Dialog');
    } else book(day, 8, main, place);
  }
}
// Der nächste Monat hat Vorgaben, die sich verteilen lassen, und eine Buchung, die dabei bleiben muss.
const next = shiftSpan(today, 'month', 1);
create.push({ day: dayRange(addDays(next, 7), addDays(next, 13)).find((d) => weekday(d) === 2)!, hours: 4, costCenterId: training, location: 'Büro', nonChargeable: false, comment: '' });
db.applyBatch({ create });
db.saveTargets([[shop, 64], [migration, 40], [app, 20]].map(([costCenterId, hours]) => ({ month: next, costCenterId, hours, location: 'Home-Office', nonChargeable: false })));
db.updateSettings({ region: 'NW' });
db.close();

process.env.DATA_DIR = dir;
process.env.APP_PASSWORD = 'demo1234';
await import('../server/index.ts');
