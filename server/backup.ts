import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { localDay } from '../shared/dates.ts';
import type { Db } from './db.ts';

const KEEP = 14;

/** Legt einmal am Tag eine vollständige Kopie der Datenbank an und behält die letzten 14. */
export function backup(db: Db, dataDir: string, now = new Date()) {
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `zeiten-${localDay(now)}.db`);
  if (existsSync(file)) return;
  db.sql.prepare('VACUUM INTO ?').run(file);
  const old = readdirSync(dir).filter((f) => /^zeiten-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) rmSync(join(dir, f));
}
