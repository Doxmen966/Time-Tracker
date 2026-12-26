import { CATEGORIES, NO_LOCATION, type Category, type CostCenterInput, type ImportData } from './types.ts';

/** Nur diese beiden Ordner des Vaults werden gelesen. */
export const VAULT_FILE = /(?:^|\/)(30_Zeiterfassung|50_Stammdaten\/Kostenstellen)\/([^/]+)\.md$/;

/** Flaches YAML, wie Obsidian es für einfache Eigenschaften schreibt. Listen und Blöcke werden übergangen. */
export function frontmatter(text: string): Record<string, string> {
  const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const out: Record<string, string> = {};
  let last = '';
  for (const line of block.split(/\r?\n/)) {
    const m = /^([\w-]+):(?:\s+(.*))?$/.exec(line);
    if (m) out[(last = m[1])] = (m[2] ?? '').trim();
    // Obsidian bricht lange Texte in eingerückte Folgezeilen um.
    else if (last && /^\s+\S/.test(line)) out[last] = `${out[last]} ${line.trim()}`.trim();
  }
  for (const [k, v] of Object.entries(out)) out[k] = unquote(v);
  return out;
}

function unquote(v: string): string {
  if (v.length > 1 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v.replaceAll('\t', ' '));
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.length > 1 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replaceAll("''", "'");
  return /^[|>][+-]?\s/.test(v) ? v.replace(/^[|>][+-]?\s+/, '') : v;
}

/** "[[Ordner/Name|Anzeige]]" → "Name" */
const link = (v = '') => v.replace(/^\[\[|\]\]$/g, '').split('|')[0].split('/').pop()!.trim();

const number = (v = '') => (v === '' ? null : Number(v.replace(',', '.')));

export interface VaultResult extends ImportData {
  /** Dateien, die sich nicht lesen ließen, mit Grund */
  problems: string[];
}

export function readVault(files: { path: string; text: string }[]): VaultResult {
  const costCenters = new Map<string, CostCenterInput>();
  const entries: ImportData['entries'] = [];
  const problems: string[] = [];

  for (const { path, text } of files) {
    // macOS packt Umlaute zerlegt ein, Links im Text sind zusammengesetzt.
    const [, folder, file] = VAULT_FILE.exec(path.normalize('NFC')) ?? [];
    if (!folder) continue;
    const fm = frontmatter(text.normalize('NFC'));
    if (folder === '30_Zeiterfassung') {
      const hours = number(fm.stunden);
      const costCenter = link(fm.kostenstelle);
      const day = (fm.datum ?? '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !hours || !(hours > 0 && hours <= 24) || !costCenter) {
        problems.push(`${file}: Datum, Stunden oder Kostenstelle fehlt`);
        continue;
      }
      entries.push({
        day, hours, costCenter, location: fm.ort || NO_LOCATION,
        nonChargeable: fm.non_chargeable === 'true', comment: fm.kommentar ?? '', source: file,
      });
    } else {
      // Zeiteinträge verlinken den Dateinamen, deshalb zählt er und nicht die Eigenschaft.
      const category = CATEGORIES.includes(fm.kategorie as Category) ? (fm.kategorie as Category) : 'Projekt';
      costCenters.set(file, {
        name: file, category, customer: link(fm.fuer), budgetDays: number(fm.budget_tage) || null,
        budgetFrom: fm.budget_von || null, budgetTo: fm.budget_bis || null, active: fm.aktiv !== 'false',
      });
    }
  }
  for (const e of entries) {
    if (costCenters.has(e.costCenter)) continue;
    costCenters.set(e.costCenter, { name: e.costCenter, category: 'Projekt', customer: '', budgetDays: null, budgetFrom: null, budgetTo: null, active: true });
    problems.push(`${e.costCenter}: keine Stammdaten gefunden, als Projekt angelegt`);
  }
  entries.sort((a, b) => a.day.localeCompare(b.day) || a.source.localeCompare(b.source));
  return { costCenters: [...costCenters.values()], entries, problems };
}
