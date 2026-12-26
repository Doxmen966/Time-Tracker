import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Batch, CostCenter, CostCenterInput, Entry, EntryInput, ImportData, ImportResult, Settings, Target } from '../shared/types.ts';
import { NO_LOCATION } from '../shared/types.ts';
import { InvalidInput } from '../shared/validate.ts';

/** Jeder Eintrag hebt PRAGMA user_version um eins. Bestehende Einträge nie ändern, nur anhängen. */
const MIGRATIONS = [
  `
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE cost_centers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL, customer TEXT NOT NULL,
    budget_days REAL, budget_from TEXT, budget_to TEXT, active INTEGER NOT NULL
  );
  CREATE TABLE entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, hours REAL NOT NULL CHECK (hours > 0),
    cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id) ON DELETE RESTRICT,
    location TEXT NOT NULL, non_chargeable INTEGER NOT NULL, comment TEXT NOT NULL, source TEXT UNIQUE
  );
  CREATE INDEX entries_day ON entries(day);
  CREATE INDEX entries_cost_center ON entries(cost_center_id);
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  CREATE TABLE push_subscriptions (endpoint TEXT PRIMARY KEY, subscription TEXT NOT NULL);
  `,
  `
  CREATE TABLE targets (
    month TEXT NOT NULL, cost_center_id INTEGER NOT NULL REFERENCES cost_centers(id) ON DELETE CASCADE,
    hours REAL NOT NULL CHECK (hours > 0), location TEXT NOT NULL, non_chargeable INTEGER NOT NULL,
    PRIMARY KEY (month, cost_center_id)
  );
  `,
];

const DEFAULT_SETTINGS: Settings = {
  reminderEnabled: true,
  reminderTime: '18:00',
  reminderDays: [0, 1, 2, 3, 4],
  ntfyUrl: '',
  targetHours: 8,
  locations: ['Home-Office', 'Büro', 'Kunde'],
  customerColors: {},
  region: '',
};

type Row = Record<string, any>;

export class Db {
  readonly sql: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.sql = new DatabaseSync(path);
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const { user_version } = this.sql.prepare('PRAGMA user_version').get() as { user_version: number };
    for (let v = user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => this.sql.exec(`${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1};`));
    }
  }

  close() {
    this.sql.close();
  }

  tx<T>(fn: () => T): T {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.sql.exec('COMMIT');
      return r;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }

  private all(q: string, ...p: any[]) {
    return this.sql.prepare(q).all(...p) as Row[];
  }
  private run(q: string, ...p: any[]) {
    return this.sql.prepare(q).run(...p);
  }

  // --- Schlüssel/Wert -------------------------------------------------------

  get<T>(key: string): T | undefined {
    const row = this.all('SELECT value FROM kv WHERE key = ?', key)[0];
    return row && JSON.parse(row.value);
  }
  set(key: string, value: unknown) {
    this.run('INSERT INTO kv VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }

  settings(): Settings {
    return { ...DEFAULT_SETTINGS, ...this.get<Partial<Settings>>('settings') };
  }
  updateSettings(patch: Partial<Settings>) {
    this.set('settings', { ...this.get<Partial<Settings>>('settings'), ...patch });
  }

  // --- Kostenstellen --------------------------------------------------------

  costCenters(): CostCenter[] {
    return this.all('SELECT * FROM cost_centers')
      .map((r): CostCenter => ({
        id: r.id, name: r.name, category: r.category, customer: r.customer,
        budgetDays: r.budget_days, budgetFrom: r.budget_from, budgetTo: r.budget_to, active: !!r.active,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  private checkNameFree(name: string, id = 0) {
    if (this.all('SELECT 1 FROM cost_centers WHERE name = ? AND id <> ?', name, id).length) {
      throw new InvalidInput('Eine Kostenstelle mit diesem Namen gibt es schon.');
    }
  }
  createCostCenter(c: CostCenterInput): number {
    this.checkNameFree(c.name);
    const { lastInsertRowid } = this.run(
      'INSERT INTO cost_centers (name, category, customer, budget_days, budget_from, budget_to, active) VALUES (?, ?, ?, ?, ?, ?, ?)',
      c.name, c.category, c.customer, c.budgetDays, c.budgetFrom, c.budgetTo, Number(c.active),
    );
    return Number(lastInsertRowid);
  }
  updateCostCenter(id: number, c: CostCenterInput): boolean {
    this.checkNameFree(c.name, id);
    return !!this.run(
      'UPDATE cost_centers SET name = ?, category = ?, customer = ?, budget_days = ?, budget_from = ?, budget_to = ?, active = ? WHERE id = ?',
      c.name, c.category, c.customer, c.budgetDays, c.budgetFrom, c.budgetTo, Number(c.active), id,
    ).changes;
  }
  removeCostCenter(id: number) {
    if (this.all('SELECT 1 FROM entries WHERE cost_center_id = ? LIMIT 1', id).length) {
      throw new InvalidInput('Auf dieser Kostenstelle liegen Buchungen. Stelle sie stattdessen auf inaktiv.');
    }
    this.run('DELETE FROM cost_centers WHERE id = ?', id);
  }

  // --- Vorgaben -------------------------------------------------------------

  targets(): Target[] {
    return this.all('SELECT * FROM targets ORDER BY month, hours DESC, cost_center_id').map((r) => ({
      month: r.month, costCenterId: r.cost_center_id, hours: r.hours, location: r.location, nonChargeable: !!r.non_chargeable,
    }));
  }
  /** Legt Vorgaben an oder ersetzt die für denselben Monat und dieselbe Kostenstelle. */
  saveTargets(list: Target[]) {
    const known = new Set(this.costCenters().map((c) => c.id));
    if (!list.every((t) => known.has(t.costCenterId))) throw new InvalidInput('Diese Kostenstelle gibt es nicht mehr.');
    this.tx(() => {
      for (const t of list) {
        this.run('INSERT OR REPLACE INTO targets (month, cost_center_id, hours, location, non_chargeable) VALUES (?, ?, ?, ?, ?)',
          t.month, t.costCenterId, t.hours, t.location, Number(t.nonChargeable));
      }
    });
  }
  removeTarget(month: string, costCenterId: number) {
    this.run('DELETE FROM targets WHERE month = ? AND cost_center_id = ?', month, costCenterId);
  }

  // --- Buchungen ------------------------------------------------------------

  entries(from = '0', to = '9'): Entry[] {
    return this.all('SELECT * FROM entries WHERE day >= ? AND day <= ? ORDER BY day, id', from, to).map((r) => ({
      id: r.id, day: r.day, hours: r.hours, costCenterId: r.cost_center_id, location: r.location,
      nonChargeable: !!r.non_chargeable, comment: r.comment, source: r.source,
    }));
  }

  private insertEntry(e: EntryInput): number {
    // Nach „Rückgängig“ kommt eine importierte Buchung mit ihrer Herkunft zurück. Ist die vergeben, gilt sie als neu.
    const source = e.source && !this.all('SELECT 1 FROM entries WHERE source = ?', e.source).length ? e.source : null;
    const { lastInsertRowid } = this.run(
      'INSERT INTO entries (day, hours, cost_center_id, location, non_chargeable, comment, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      e.day, e.hours, e.costCenterId, e.location, Number(e.nonChargeable), e.comment, source,
    );
    return Number(lastInsertRowid);
  }

  /** Führt alles oder nichts aus. Gibt die Ids der neuen Buchungen in der Reihenfolge von `create` zurück. */
  applyBatch({ create = [], update = [], remove = [] }: Batch): number[] {
    const known = new Set(this.costCenters().map((c) => c.id));
    if (![...create, ...update].every((e) => known.has(e.costCenterId))) {
      throw new InvalidInput('Diese Kostenstelle gibt es nicht mehr.');
    }
    return this.tx(() => {
      for (const id of remove) this.run('DELETE FROM entries WHERE id = ?', id);
      for (const e of update) {
        const { changes } = this.run(
          'UPDATE entries SET day = ?, hours = ?, cost_center_id = ?, location = ?, non_chargeable = ?, comment = ? WHERE id = ?',
          e.day, e.hours, e.costCenterId, e.location, Number(e.nonChargeable), e.comment, e.id,
        );
        if (!changes) throw new InvalidInput('Diese Buchung wurde inzwischen gelöscht.');
      }
      return create.map((e) => this.insertEntry(e));
    });
  }

  /** Ergänzt, was noch fehlt. Vorhandene Kostenstellen und Buchungen bleiben, wie sie sind. */
  import(data: ImportData, dryRun: boolean): ImportResult {
    const ids = new Map(this.costCenters().map((c) => [c.name, c.id]));
    const seen = new Set(this.all('SELECT source FROM entries WHERE source IS NOT NULL').map((r) => r.source));
    const centers = data.costCenters.filter((c) => !ids.has(c.name));
    const entries = data.entries.filter((e) => !seen.has(e.source));
    const result = { entries: entries.length, skipped: data.entries.length - entries.length, costCenters: centers.length };
    if (dryRun) return result;
    this.tx(() => {
      for (const c of centers) ids.set(c.name, this.createCostCenter(c));
      for (const { costCenter, ...e } of entries) {
        const costCenterId = ids.get(costCenter);
        if (!costCenterId) throw new InvalidInput(`Die Kostenstelle „${costCenter}“ fehlt.`);
        this.insertEntry({ ...e, costCenterId });
      }
      // Orte aus dem Import in der Reihenfolge ihrer Häufigkeit, die Vorgaben braucht dann niemand mehr.
      const used = this.all('SELECT location FROM entries WHERE location <> ? GROUP BY location ORDER BY count(*) DESC', NO_LOCATION).map((r) => r.location);
      const own = this.get<Partial<Settings>>('settings')?.locations ?? [];
      if (used.length) this.updateSettings({ locations: [...own, ...used.filter((l) => !own.includes(l))] });
    });
    return result;
  }

  // --- Anmeldung und Geräte -------------------------------------------------

  addSession(hash: string, expires: number) {
    this.run('DELETE FROM sessions WHERE expires < ?', Date.now());
    this.run('INSERT INTO sessions VALUES (?, ?)', hash, expires);
  }
  hasSession(hash: string) {
    return this.all('SELECT 1 FROM sessions WHERE token_hash = ? AND expires > ?', hash, Date.now()).length > 0;
  }
  removeSession(hash: string) {
    this.run('DELETE FROM sessions WHERE token_hash = ?', hash);
  }
  removeAllSessions() {
    this.run('DELETE FROM sessions');
  }

  subscriptions(): { endpoint: string; subscription: any }[] {
    return this.all('SELECT * FROM push_subscriptions').map((r) => ({ endpoint: r.endpoint, subscription: JSON.parse(r.subscription) }));
  }
  addSubscription(sub: { endpoint: string }) {
    this.run('INSERT OR REPLACE INTO push_subscriptions VALUES (?, ?)', sub.endpoint, JSON.stringify(sub));
  }
  removeSubscription(endpoint: string) {
    this.run('DELETE FROM push_subscriptions WHERE endpoint = ?', endpoint);
  }
}
