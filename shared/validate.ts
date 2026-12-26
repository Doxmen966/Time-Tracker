import { isDay, type Day } from './dates.ts';
import { isRegion } from './holidays.ts';
import { round } from './logic.ts';
import { CATEGORIES, NO_LOCATION, type Batch, type Category, type CostCenterInput, type Entry, type EntryInput, type ImportData, type ImportEntry, type Settings, type Target } from './types.ts';

/** Eingaben, die der Server ablehnt. Der Text geht an die Oberfläche. */
export class InvalidInput extends Error {}

function fail(message: string): never {
  throw new InvalidInput(message);
}

export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Zahl mit Komma oder Punkt. null für leer, undefined für ungültig. */
export function parseNumber(s: string): number | null | undefined {
  const t = s.trim();
  if (!t) return null;
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : undefined;
}

const day = (raw: unknown): Day => (isDay(raw) && raw >= '2000-01-01' && raw < '2100-01-01' ? raw : fail('Ungültiges Datum.'));
const optionalDay = (raw: unknown): Day | null => (raw === null || raw === undefined || raw === '' ? null : day(raw));

function text(raw: unknown, max: number, what: string): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') fail(`${what}: ungültiger Text.`);
  const s = raw.trim();
  return s.length > max ? fail(`${what}: höchstens ${max} Zeichen.`) : s;
}

export function checkHours(raw: unknown): number {
  const h = typeof raw === 'number' ? round(raw) : NaN;
  return h > 0 && h <= 24 ? h : fail('Stunden müssen zwischen 0 und 24 liegen.');
}

const base = (raw: any) => ({
  day: day(raw?.day),
  hours: checkHours(raw.hours),
  location: text(raw.location, 60, 'Ort') || NO_LOCATION,
  nonChargeable: raw.nonChargeable === true,
  comment: text(raw.comment, 2000, 'Kommentar'),
});

export function checkEntry(raw: any): EntryInput {
  if (!Number.isInteger(raw?.costCenterId)) fail('Bitte eine Kostenstelle wählen.');
  return { ...base(raw), costCenterId: raw.costCenterId, source: raw.source ? text(raw.source, 300, 'Herkunft') : null };
}

const list = (raw: unknown, max: number): any[] => {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > max) fail('Ungültige Anfrage.');
  return raw;
};

export function checkBatch(raw: any): Required<Batch> {
  const id = (v: unknown): number => (Number.isInteger(v) ? (v as number) : fail('Ungültige Anfrage.'));
  return {
    create: list(raw.create, 2000).map(checkEntry),
    update: list(raw.update, 2000).map((e): Entry => ({ ...checkEntry(e), id: id(e.id) })),
    remove: list(raw.remove, 2000).map(id),
  };
}

const month = (raw: unknown): Day => (day(raw).endsWith('-01') ? (raw as Day) : fail('Ungültiger Monat.'));

export function checkTargets(raw: any): Target[] {
  return list(raw.targets, 500).map((t) => {
    if (!Number.isInteger(t?.costCenterId)) fail('Bitte eine Kostenstelle wählen.');
    const hours = typeof t.hours === 'number' ? round(t.hours) : NaN;
    if (!(hours > 0 && hours <= 744)) fail('Die Vorgabe muss zwischen 0 und 744 Stunden liegen.');
    return {
      month: month(t.month), costCenterId: t.costCenterId, hours,
      location: text(t.location, 60, 'Ort') || NO_LOCATION, nonChargeable: t.nonChargeable === true,
    };
  });
}

export function checkCostCenter(raw: any): CostCenterInput {
  const name = text(raw?.name, 120, 'Name') || fail('Bitte einen Namen eintragen.');
  const category: Category = CATEGORIES.includes(raw.category) ? raw.category : fail('Bitte eine Kategorie wählen.');
  const b = raw.budgetDays ?? null;
  if (b !== null && !(typeof b === 'number' && b > 0 && b <= 10_000)) fail('Das Budget muss größer als 0 sein.');
  const budgetFrom = optionalDay(raw.budgetFrom);
  const budgetTo = optionalDay(raw.budgetTo);
  if (budgetFrom && budgetTo && budgetFrom > budgetTo) fail('Das Budget endet vor seinem Beginn.');
  return { name, category, customer: text(raw.customer, 120, 'Kunde'), budgetDays: b, budgetFrom, budgetTo, active: raw.active !== false };
}

export function checkImport(raw: any): ImportData {
  return {
    costCenters: list(raw.costCenters, 5000).map(checkCostCenter),
    entries: list(raw.entries, 50_000).map((e): ImportEntry => ({
      ...base(e),
      costCenter: text(e.costCenter, 120, 'Kostenstelle') || fail('Eine Buchung hat keine Kostenstelle.'),
      source: text(e.source, 300, 'Herkunft') || fail('Eine Buchung hat keine Herkunft.'),
    })),
  };
}

export function checkSettings(raw: any): Partial<Settings> {
  const s: Partial<Settings> = {};
  if (typeof raw.reminderEnabled === 'boolean') s.reminderEnabled = raw.reminderEnabled;
  if (raw.reminderTime !== undefined) s.reminderTime = isTime(raw.reminderTime) ? raw.reminderTime : fail('Ungültige Uhrzeit.');
  if (raw.reminderDays !== undefined) {
    const days = list(raw.reminderDays, 7);
    if (!days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) fail('Ungültige Wochentage.');
    s.reminderDays = [...new Set<number>(days)].sort();
  }
  if (raw.ntfyUrl !== undefined) {
    const url = text(raw.ntfyUrl, 500, 'ntfy');
    if (url && !(URL.canParse(url) && /^https?:$/.test(new URL(url).protocol))) {
      fail('Bitte eine vollständige Adresse eintragen, z. B. https://ntfy.sh/mein-thema');
    }
    s.ntfyUrl = url;
  }
  if (raw.region !== undefined) s.region = raw.region === '' || isRegion(raw.region) ? raw.region : fail('Unbekanntes Bundesland.');
  if (raw.targetHours !== undefined) s.targetHours = checkHours(raw.targetHours);
  if (raw.locations !== undefined) {
    const names = list(raw.locations, 30).map((l) => text(l, 60, 'Ort')).filter((l) => l && l !== NO_LOCATION);
    s.locations = [...new Set(names)];
  }
  if (raw.customerColors !== undefined) {
    const map = raw.customerColors;
    if (!map || typeof map !== 'object' || Array.isArray(map)) fail('Ungültige Farben.');
    s.customerColors = Object.fromEntries(
      list(Object.entries(map), 5000).map(([customer, color]) => [
        text(customer, 120, 'Kunde') || fail('Eine Farbe hat keinen Kunden.'),
        typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : fail('Ungültige Farbe.'),
      ]),
    );
  }
  return s;
}
