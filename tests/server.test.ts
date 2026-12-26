import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { backup } from '../server/backup.ts';
import { Db } from '../server/db.ts';
import { Notifier, reminderDue, reminderMessage } from '../server/reminder.ts';
import type { AppData, Entry } from '../shared/types.ts';

function client(db = new Db(':memory:'), envPassword?: string) {
  const app = createApp(db, new Notifier(db), envPassword);
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return res;
  };
  const data = async () => (await (await call('GET', '/api/data')).json()) as AppData;
  return { db, call, data };
}

async function ready() {
  const c = client();
  await c.call('POST', '/api/setup', { password: 'geheim123' });
  const { id } = await (await c.call('POST', '/api/cost-centers', { name: 'ABC01 Projekt; "Eins"', category: 'Projekt', customer: 'Muster' })).json();
  return { ...c, center: id as number };
}
const entry = (day: string, costCenterId: number, patch = {}) => ({ day, hours: 8, costCenterId, location: 'Büro', nonChargeable: false, comment: '', ...patch });

test('Anmeldung schützt alle Daten', async () => {
  const c = client();
  for (const path of ['/api/data', '/api/export.csv?from=2026-01-01&to=2026-12-31', '/api/export.xlsx?from=2026-01-01&to=2026-12-31']) {
    assert.equal((await c.call('GET', path)).status, 401);
  }
  for (const path of ['/api/entries', '/api/entries/repeat', '/api/import']) assert.equal((await c.call('POST', path, {})).status, 401);
  assert.equal((await c.call('POST', '/api/setup', { password: 'kurz' })).status, 400);
  assert.equal((await c.call('POST', '/api/setup', { password: 'geheim123' })).status, 200);
  assert.equal((await c.call('GET', '/api/data')).status, 200);
  assert.equal((await c.call('POST', '/api/setup', { password: 'anderes123' })).status, 409);
  await c.call('POST', '/api/logout');
  assert.equal((await c.call('GET', '/api/data')).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await c.call('POST', '/api/login', { password: 'falsch' })).status, 403);
  assert.equal((await c.call('POST', '/api/login', { password: 'geheim123' })).status, 429);
});

test('APP_PASSWORD hat Vorrang und meldet bei Änderung ab', async () => {
  const c = await ready();
  const env = client(c.db, 'aus-unraid');
  assert.equal((await c.call('GET', '/api/data')).status, 401);
  assert.equal((await env.call('POST', '/api/login', { password: 'geheim123' })).status, 403);
  assert.equal((await env.call('POST', '/api/login', { password: 'aus-unraid' })).status, 200);
});

test('Buchungen: anlegen, ändern, löschen, alles oder nichts', async () => {
  const c = await ready();
  const { created } = await (await c.call('POST', '/api/entries', { create: [entry('2026-12-22', c.center), entry('2026-12-21', c.center, { hours: 2.5 })] })).json();
  assert.equal(created.length, 2);
  let list = (await c.data()).entries;
  assert.deepEqual(list.map((e) => [e.id, e.day, e.hours]), [[created[1], '2026-12-21', 2.5], [created[0], '2026-12-22', 8]]);

  await c.call('POST', '/api/entries', { update: [{ ...list[0], hours: 4, comment: 'neu' }], remove: [created[0]] });
  list = (await c.data()).entries;
  assert.deepEqual(list.map((e) => [e.hours, e.comment]), [[4, 'neu']]);

  // Die zweite Änderung scheitert, also darf auch die erste nicht bleiben.
  const bad = await c.call('POST', '/api/entries', { create: [entry('2026-12-23', c.center)], update: [{ ...list[0], id: 999 }] });
  assert.equal(bad.status, 400);
  assert.equal((await c.call('POST', '/api/entries', { create: [entry('2026-12-23', 77)] })).status, 400);
  assert.equal((await c.data()).entries.length, 1);
});

test('Kostenstellen: Namen eindeutig, benutzte nicht löschbar', async () => {
  const c = await ready();
  const body = { name: 'Urlaub', category: 'Abwesenheit', customer: '' };
  const { id } = await (await c.call('POST', '/api/cost-centers', body)).json();
  assert.equal((await c.call('POST', '/api/cost-centers', body)).status, 400);
  assert.equal((await c.call('PUT', `/api/cost-centers/${id}`, { ...body, active: false })).status, 200);
  await c.call('POST', '/api/entries', { create: [entry('2026-12-22', id)] });
  assert.equal((await c.call('DELETE', `/api/cost-centers/${id}`)).status, 400);
  assert.equal((await c.call('DELETE', `/api/cost-centers/${c.center}`)).status, 200);
  assert.deepEqual((await c.data()).costCenters.map((x) => [x.name, x.active]), [['Urlaub', false]]);
});

test('Kundenfarben: speichern, entfernen, Ungültiges ablehnen', async () => {
  const c = await ready();
  const colors = async () => (await c.data()).settings.customerColors;
  // Einstellungen aus der Zeit vor den Farben haben noch keinen Eintrag.
  c.db.set('settings', { targetHours: 7 });
  assert.deepEqual(await colors(), {});
  assert.equal((await c.call('PATCH', '/api/settings', { customerColors: { Muster: '#D9363E' } })).status, 200);
  for (const bad of [{ Muster: 'red' }, { Muster: '#fff;x:y' }, { '': '#d9363e' }, ['#d9363e'], null]) {
    assert.equal((await c.call('PATCH', '/api/settings', { customerColors: bad })).status, 400);
  }
  await c.call('PATCH', '/api/settings', { reminderTime: '17:00' });
  assert.deepEqual(await colors(), { Muster: '#d9363e' });
  assert.equal((await c.data()).settings.targetHours, 7);
  await c.call('PATCH', '/api/settings', { customerColors: {} });
  assert.deepEqual(await colors(), {});
});

test('Vorgaben: anlegen, ersetzen, löschen, Ungültiges ablehnen', async () => {
  const c = await ready();
  const target = { month: '2027-02-01', costCenterId: c.center, hours: 40, location: 'Büro', nonChargeable: false };
  const save = async (t: object) => (await c.call('POST', '/api/targets', { targets: [t] })).status;
  assert.equal(await client(c.db).call('POST', '/api/targets', { targets: [] }).then((r) => r.status), 401);
  assert.equal(await save(target), 200);
  assert.equal(await save({ ...target, hours: 60 }), 200);
  assert.deepEqual((await c.data()).targets, [{ ...target, hours: 60 }]);
  for (const bad of [{ month: '2027-02-02' }, { hours: 0 }, { hours: 745 }, { hours: '8' }, { costCenterId: 99 }]) assert.equal(await save({ ...target, ...bad }), 400);
  await save({ ...target, month: '2027-03-01' });
  assert.equal((await c.call('DELETE', `/api/targets/2027-02-01/${c.center}`)).status, 200);
  assert.deepEqual((await c.data()).targets.map((t) => t.month), ['2027-03-01']);
  // Vorgaben halten eine unbenutzte Kostenstelle nicht fest.
  assert.equal((await c.call('DELETE', `/api/cost-centers/${c.center}`)).status, 200);
  assert.deepEqual((await c.data()).targets, []);
});

test('Import lässt sich wiederholen und überschreibt nichts', async () => {
  const c = await ready();
  const costCenter = { name: 'NEU01', category: 'Projekt', customer: 'Muster' };
  const imported = (day: string, source: string) => ({ day, hours: 8, costCenter: 'NEU01', location: 'Remote', nonChargeable: false, comment: '', source });
  const first = { costCenters: [costCenter], entries: [imported('2026-12-21', 'a'), imported('2026-12-22', 'b')] };
  assert.deepEqual(await (await c.call('POST', '/api/import', { ...first, dryRun: true })).json(), { entries: 2, skipped: 0, costCenters: 1 });
  assert.equal((await c.data()).entries.length, 0);
  await c.call('POST', '/api/import', first);
  const [a, b] = (await c.data()).entries;
  await c.call('POST', '/api/entries', { update: [{ ...a, hours: 3 }], remove: [b.id] });
  // „Rückgängig“ legt die gelöschte Buchung samt Herkunft neu an.
  const { id: _, ...restored } = b as Entry;
  await c.call('POST', '/api/entries', { create: [restored] });
  const again = await (await c.call('POST', '/api/import', { ...first, entries: [...first.entries, imported('2026-12-23', 'c')] })).json();
  assert.deepEqual(again, { entries: 1, skipped: 2, costCenters: 0 });
  const d = await c.data();
  assert.deepEqual(d.entries.map((e) => e.hours), [3, 8, 8]);
  assert.deepEqual(d.settings.locations, ['Remote']);
});

test('Knopf in der Erinnerung bucht nur leere Tage', async () => {
  const c = await ready();
  assert.equal((await c.call('POST', '/api/entries/repeat', { day: '2026-12-22' })).status, 409);
  await c.call('POST', '/api/entries', { create: [entry('2026-12-21', c.center, { comment: 'alt' })] });
  assert.deepEqual(await (await c.call('POST', '/api/entries/repeat', { day: '2026-12-22' })).json(), { hours: 8 });
  assert.equal((await c.call('POST', '/api/entries/repeat', { day: '2026-12-22' })).status, 409);
  assert.deepEqual((await c.data()).entries.map((e) => [e.day, e.comment]), [['2026-12-21', 'alt'], ['2026-12-22', '']]);
});

test('Export: CSV für deutsches Excel und Excel-Mappe', async () => {
  const c = await ready();
  await c.call('POST', '/api/entries', { create: [entry('2026-12-22', c.center, { hours: 2.5, comment: '=1+1' }), entry('2027-01-04', c.center)] });
  const csv = await (await c.call('GET', '/api/export.csv?from=2026-12-01&to=2026-12-31')).text();
  assert.equal(csv.split('\r\n')[1], '2026-12-22;Di;52;2,5;0,3125;"ABC01 Projekt; ""Eins""";Projekt;Muster;Büro;nein;\'=1+1');
  assert.equal(csv.split('\r\n').length, 3);
  const xlsx = await c.call('GET', '/api/export.xlsx?from=2026-12-01&to=2027-01-31');
  assert.equal(Buffer.from(await xlsx.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  assert.equal((await c.call('GET', '/api/export.xlsx?from=2030-01-01&to=2030-01-31')).status, 200);
  assert.equal((await c.call('GET', '/api/export.csv?from=x&to=y')).status, 400);
});

test('Erinnerung: Uhrzeit, Wochentage und fehlende Stunden', () => {
  const s = new Db(':memory:').settings();
  const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m); // 22.12.2026 ist ein Dienstag
  const none = () => 0;
  assert.equal(reminderDue(at(22, 17, 59), s, undefined, none), null);
  assert.equal(reminderDue(at(22, 18), s, undefined, none), '2026-12-22');
  assert.equal(reminderDue(at(22, 18), s, undefined, () => 4), '2026-12-22');
  assert.equal(reminderDue(at(22, 18), s, undefined, () => 8), null);
  assert.equal(reminderDue(at(22, 18), s, '2026-12-22', none), null);
  assert.equal(reminderDue(at(22, 21, 1), s, undefined, none), null);
  assert.equal(reminderDue(at(26, 18), s, undefined, none), null);
  assert.equal(reminderDue(at(19, 18), { ...s, reminderDays: [5] }, undefined, none), '2026-12-19');
  assert.equal(reminderDue(at(25, 18), s, undefined, none), null); // 1. Weihnachtstag
  const epiphany = new Date(2026, 0, 6, 18);
  assert.equal(reminderDue(epiphany, s, undefined, none), '2026-01-06');
  assert.equal(reminderDue(epiphany, { ...s, region: 'BW' }, undefined, none), null);
  assert.equal(reminderDue(at(22, 18), { ...s, reminderEnabled: false }, undefined, none), null);
});

test('Text der Erinnerung nennt Vorlage und offene Tage', async () => {
  const c = await ready();
  await c.call('POST', '/api/entries', { create: [entry('2026-12-18', c.center)] });
  const m = reminderMessage(c.db, '2026-12-22');
  assert.equal(m.repeat, 'Wie Fr buchen');
  assert.equal(m.body, 'Für heute ist noch nichts gebucht. Ein weiterer Tag ist offen. Zuletzt: 8 h ABC01 Projekt; "Eins".');
  await c.call('POST', '/api/entries', { create: [entry('2026-12-22', c.center, { hours: 4 })] });
  assert.equal(reminderMessage(c.db, '2026-12-22').repeat, undefined);
});

test('Sicherung: eine Kopie pro Tag, höchstens 14', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zeiten-'));
  const db = new Db(join(dir, 'zeiten.db'));
  for (let d = 1; d <= 16; d++) {
    backup(db, dir, new Date(2026, 0, d));
    backup(db, dir, new Date(2026, 0, d));
  }
  const files = readdirSync(join(dir, 'backups')).sort();
  assert.equal(files.length, 14);
  assert.equal(files[0], 'zeiten-2026-01-03.db');
  const copy = new Db(join(dir, 'backups', files[0]));
  assert.equal(copy.settings().reminderTime, '18:00');
  copy.close();
  db.close();
  rmSync(dir, { recursive: true });
});
