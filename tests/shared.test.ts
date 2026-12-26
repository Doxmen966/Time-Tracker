import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoWeek, shiftSpan, spanEnd, spanLabel, spanStart, weekday } from '../shared/dates.ts';
import { budgets, fillDays, gridRows, openDays, recentCostCenters, repeatSuggestion } from '../shared/logic.ts';
import { frontmatter, readVault } from '../shared/obsidian.ts';
import type { CostCenter, Entry } from '../shared/types.ts';
import { InvalidInput, checkBatch, checkCostCenter, checkSettings, parseNumber } from '../shared/validate.ts';

const center = (id: number, patch: Partial<CostCenter> = {}): CostCenter => ({
  id, name: `K${id}`, category: 'Projekt', customer: '', budgetDays: null, budgetFrom: null, budgetTo: null, active: true, ...patch,
});
let nextId = 1;
const entry = (day: string, hours: number, costCenterId = 1, patch: Partial<Entry> = {}): Entry => ({
  id: nextId++, day, hours, costCenterId, location: 'Home-Office', nonChargeable: false, comment: '', ...patch,
});

test('Zeiträume über Jahres- und Quartalsgrenzen', () => {
  assert.equal(isoWeek('2026-12-31'), 53);
  assert.equal(isoWeek('2027-01-03'), 53);
  assert.equal(isoWeek('2027-01-04'), 1);
  assert.equal(spanStart('2026-12-26', 'quarter'), '2026-10-01');
  assert.equal(shiftSpan('2026-12-26', 'quarter', 1), '2027-01-01');
  assert.equal(shiftSpan('2026-01-31', 'month', 1), '2026-02-01');
  assert.equal(spanEnd('2028-02-10', 'month'), '2028-02-29');
  assert.equal(spanLabel('2026-12-26', 'quarter'), '4. Quartal 2026');
  assert.match(spanLabel('2026-12-31', 'week'), /^KW 53, 28\. Dez\.? bis 3\. Jan\.? 2027$/);
});

test('Offene Tage: nur Werktage seit der ersten Buchung', () => {
  // 18.12.2026 ist ein Freitag
  const list = [entry('2026-12-18', 8), entry('2026-12-22', 4), entry('2026-12-24', 8)];
  assert.deepEqual(openDays(list, '2026-12-23', 8), [
    { day: '2026-12-23', missing: 8 },
    { day: '2026-12-22', missing: 4 },
    { day: '2026-12-21', missing: 8 },
  ]);
  assert.deepEqual(openDays([], '2026-12-23', 8), []);
});

test('Vorlage: letzter Arbeitstag ohne Abwesenheit, inaktive Kostenstellen und Kommentar', () => {
  const centers = [center(1), center(2, { category: 'Abwesenheit' }), center(3, { active: false })];
  const list = [entry('2026-12-16', 4, 1, { comment: 'alt' }), entry('2026-12-16', 4, 1, { location: 'Kunde' }), entry('2026-12-17', 8, 3), entry('2026-12-18', 8, 2), entry('2026-12-30', 8, 1)];
  const s = repeatSuggestion(list, centers, '2026-12-21')!;
  assert.equal(s.from, '2026-12-16');
  assert.deepEqual(s.entries.map((e) => [e.day, e.hours, e.location, e.comment]), [['2026-12-21', 4, 'Home-Office', ''], ['2026-12-21', 4, 'Kunde', '']]);
  assert.equal(repeatSuggestion(list, centers, '2026-12-16'), null);
  assert.deepEqual(recentCostCenters(list, centers, '2026-12-21').map((c) => c.id), [2, 1]);
});

test('Tabelle: Zeile je Kostenstelle, Ort und Non Chargeable', () => {
  const list = [entry('2026-12-14', 4), entry('2026-12-14', 2), entry('2026-12-15', 8, 1, { location: 'Kunde' }), entry('2026-12-15', 1, 1, { nonChargeable: true })];
  const rows = gridRows(list, [center(1), center(2)], [{ costCenterId: 2, location: 'Kunde', nonChargeable: false }]);
  assert.deepEqual(rows.map((r) => [r.costCenterId, r.location, r.nonChargeable, r.total]), [
    [1, 'Home-Office', false, 6], [1, 'Home-Office', true, 1], [1, 'Kunde', false, 8], [2, 'Kunde', false, 0],
  ]);
  assert.equal(rows[0].cells.get('2026-12-14')!.length, 2);
});

test('Zeitraum füllen lässt Wochenenden und gebuchte Tage aus', () => {
  const r = fillDays({ from: '2026-12-18', to: '2026-12-23', weekdays: [0, 1, 2, 3, 4], skipBooked: true }, [entry('2026-12-22', 1)], weekday);
  assert.deepEqual(r, { days: ['2026-12-18', '2026-12-21', '2026-12-23'], skipped: 1 });
});

test('Budget zählt nur den Zeitraum und trennt Vorgemerktes', () => {
  const c = center(1, { budgetDays: 3, budgetFrom: '2026-12-01', budgetTo: '2026-12-31' });
  const list = [entry('2026-11-30', 8), entry('2026-12-01', 8), entry('2026-12-20', 4), entry('2026-12-28', 8), entry('2027-01-04', 8)];
  const [b] = budgets(list, [c, center(2)], '2026-12-22');
  assert.deepEqual([b.booked, b.planned, b.rest], [1.5, 1, 0.5]);
});

test('Eingaben werden geprüft', () => {
  assert.equal(parseNumber('2,5'), 2.5);
  assert.equal(parseNumber(' '), null);
  assert.equal(parseNumber('8h'), undefined);
  const e = { day: '2026-12-22', hours: 8, costCenterId: 1, location: '', nonChargeable: false, comment: ' x ' };
  assert.deepEqual(checkBatch({ create: [e] }).create[0], { ...e, location: 'N/A', comment: 'x', source: null });
  for (const bad of [{ hours: 0 }, { hours: 25 }, { hours: '8' }, { day: '2026-02-30' }, { costCenterId: null }, { comment: 5 }]) {
    assert.throws(() => checkBatch({ create: [{ ...e, ...bad }] }), InvalidInput);
  }
  assert.throws(() => checkCostCenter({ name: 'x', category: 'Quatsch' }), InvalidInput);
  assert.throws(() => checkCostCenter({ name: 'x', category: 'Projekt', budgetFrom: '2026-02-01', budgetTo: '2026-01-01' }), InvalidInput);
  assert.throws(() => checkSettings({ ntfyUrl: 'ntfy.sh/x' }), InvalidInput);
  assert.deepEqual(checkSettings({ reminderDays: [4, 0, 4], fremd: 1 }), { reminderDays: [0, 4] });
});

test('Obsidian: Eigenschaften und Links', () => {
  assert.deepEqual(frontmatter('---\r\na: "x: \\"y\\""\r\nb: \'it\'\'s\'\r\nc:\r\ntags:\r\n  - work\r\n---\r\nText'), { a: 'x: "y"', b: "it's", c: '', tags: '- work' });
  const file = (day: string, extra: string) => `---\ndatum: ${day}\n${extra}\n---\n`;
  const v = readVault([
    { path: 'Vault-main/50_Stammdaten/Kostenstellen/ABC01 Einführung.md', text: '---\nkostenstelle: x\nkategorie: Intern\nfuer: "[[Muster]]"\nbudget_tage: "3"\naktiv: false\n---' },
    { path: 'Vault-main/30_Zeiterfassung/2026-01-02 ABC01.md', text: file('2026-01-02', 'stunden: 4\nkostenstelle: "[[ABC01 Einfu\u0308hrung]]"\nort: Kunde\nnon_chargeable: true\nkommentar: "a, b"') },
    { path: 'Vault-main/30_Zeiterfassung/2026-01-01 Neu.md', text: file('2026-01-01', 'stunden: 8\nkostenstelle: "[[Ordner/Neu|Anzeige]]"\nort:') },
    { path: 'Vault-main/30_Zeiterfassung/kaputt.md', text: file('morgen', 'stunden: 8') },
    { path: 'Vault-main/20_Notes/Privat.md', text: 'geheim' },
  ]);
  assert.deepEqual(v.costCenters.map((c) => [c.name, c.category, c.customer, c.budgetDays, c.active]), [
    ['ABC01 Einführung', 'Intern', 'Muster', 3, false], ['Neu', 'Projekt', '', null, true],
  ]);
  assert.deepEqual(v.entries.map((e) => [e.day, e.hours, e.costCenter, e.location, e.nonChargeable, e.comment]), [
    ['2026-01-01', 8, 'Neu', 'N/A', false, ''], ['2026-01-02', 4, 'ABC01 Einführung', 'Kunde', true, 'a, b'],
  ]);
  assert.equal(v.problems.length, 2);
});
