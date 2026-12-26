import { addDays, dayRange, weekday, type Day } from './dates.ts';

/** Bundesländer. Bayern doppelt, weil Mariä Himmelfahrt dort nur in überwiegend katholischen Gemeinden frei ist. */
export const REGIONS = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern, mit Mariä Himmelfahrt',
  'BY-OM': 'Bayern, ohne Mariä Himmelfahrt',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
} as const;
export type Region = keyof typeof REGIONS;
export const isRegion = (s: unknown): s is Region => typeof s === 'string' && Object.hasOwn(REGIONS, s);

/** Ostersonntag nach der Gaußschen Osterformel in der Fassung von Meeus */
function easter(y: number): Day {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

function build(year: number, region: Region | ''): Map<Day, string> {
  const e = easter(year);
  const m = new Map<Day, string>();
  const land = region.slice(0, 2);
  const add = (day: Day, name: string, lands?: string) => {
    if (!lands || (land && lands.split(' ').includes(land))) m.set(day, name);
  };
  const on = (date: string) => `${year}-${date}`;
  add(on('01-01'), 'Neujahr');
  add(on('01-06'), 'Heilige Drei Könige', 'BW BY ST');
  add(on('03-08'), 'Internationaler Frauentag', 'BE MV');
  add(addDays(e, -2), 'Karfreitag');
  add(addDays(e, 1), 'Ostermontag');
  add(on('05-01'), 'Tag der Arbeit');
  add(addDays(e, 39), 'Christi Himmelfahrt');
  add(addDays(e, 50), 'Pfingstmontag');
  add(addDays(e, 60), 'Fronleichnam', 'BW BY HE NW RP SL');
  if (region !== 'BY-OM') add(on('08-15'), 'Mariä Himmelfahrt', 'BY SL');
  add(on('09-20'), 'Weltkindertag', 'TH');
  add(on('10-03'), 'Tag der Deutschen Einheit');
  add(on('10-31'), 'Reformationstag', 'BB HB HH MV NI SN ST SH TH');
  add(on('11-01'), 'Allerheiligen', 'BW BY NW RP SL');
  // Mittwoch vor dem 23. November
  add(dayRange(on('11-16'), on('11-22')).find((d) => weekday(d) === 2)!, 'Buß- und Bettag', 'SN');
  add(on('12-25'), '1. Weihnachtstag');
  add(on('12-26'), '2. Weihnachtstag');
  return m;
}

const cache = new Map<string, Map<Day, string>>();

/** Name des gesetzlichen Feiertags. Ohne Bundesland gelten nur die bundesweiten. */
export function holidayName(day: Day, region: Region | ''): string | undefined {
  const key = `${day.slice(0, 4)}${region}`;
  let year = cache.get(key);
  if (!year) cache.set(key, (year = build(Number(day.slice(0, 4)), region)));
  return year.get(day);
}
