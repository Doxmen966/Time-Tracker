import type { Day } from './dates.ts';

export const CATEGORIES = ['Projekt', 'Intern', 'Abwesenheit'] as const;
export type Category = (typeof CATEGORIES)[number];

/** Ort für alles ohne Arbeitsort, z. B. Urlaub. Gibt es immer, unabhängig von den Einstellungen. */
export const NO_LOCATION = 'N/A';
/** 1 Personentag (PT) */
export const HOURS_PER_DAY = 8;

export interface CostCenterInput {
  name: string;
  category: Category;
  customer: string;
  budgetDays: number | null;
  budgetFrom: Day | null;
  budgetTo: Day | null;
  active: boolean;
}
export interface CostCenter extends CostCenterInput {
  id: number;
}

export interface EntryInput {
  day: Day;
  hours: number;
  costCenterId: number;
  location: string;
  nonChargeable: boolean;
  comment: string;
  /** Herkunft bei importierten Buchungen, verhindert Doppelungen beim erneuten Import */
  source?: string | null;
}
export interface Entry extends EntryInput {
  id: number;
}

/** Alle Änderungen an Buchungen laufen darüber, ganz oder gar nicht. */
export interface Batch {
  create?: EntryInput[];
  update?: Entry[];
  remove?: number[];
}

export interface Settings {
  reminderEnabled: boolean;
  reminderTime: string;
  /** 0 = Montag … 6 = Sonntag */
  reminderDays: number[];
  ntfyUrl: string;
  /** Soll an einem Werktag */
  targetHours: number;
  locations: string[];
  /** Kunde → Farbe als #rrggbb. Ohne Eintrag gilt die Farbe der Kategorie. */
  customerColors: Record<string, string>;
}

export interface ReminderLog {
  at: string;
  sent: number;
  errors: string[];
}

export interface AppData {
  costCenters: CostCenter[];
  entries: Entry[];
  settings: Settings;
  vapidPublicKey: string;
  devices: number;
  reminderLog: ReminderLog | null;
  serverTime: string;
  timeZone: string;
  passwordFromEnv: boolean;
}

/** Kostenstellen kommen beim Import über den Namen, Ids gibt es dort noch nicht. */
export interface ImportEntry extends Omit<EntryInput, 'costCenterId' | 'source'> {
  costCenter: string;
  source: string;
}
export interface ImportData {
  costCenters: CostCenterInput[];
  entries: ImportEntry[];
}
export interface ImportResult {
  entries: number;
  skipped: number;
  costCenters: number;
}
