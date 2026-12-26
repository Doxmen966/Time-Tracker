import { useState } from 'react';
import { formatNumber, recentCostCenters } from '../../shared/logic.ts';
import { CATEGORIES, NO_LOCATION, type CostCenter, type EntryInput } from '../../shared/types.ts';
import type { Day } from '../../shared/dates.ts';
import { useStore } from '../store.tsx';
import { CenterDot } from './color.tsx';
import { Chip, Labeled, NumberInput, Toggle } from './ui.tsx';

const QUICK_HOURS = [8, 4, 2, 1];

export function CostCenterSelect(props: { id?: string; value: number | null; onChange: (id: number | null) => void; placeholder?: string; label?: string }) {
  const { data } = useStore();
  const options = data.costCenters.filter((c) => c.active || c.id === props.value);
  return (
    <select id={props.id} aria-label={props.label} value={props.value ?? ''} onChange={(e) => props.onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{props.placeholder ?? 'Kostenstelle wählen'}</option>
      {CATEGORIES.map((cat) => {
        const list = options.filter((c) => c.category === cat);
        return (
          list.length > 0 && (
            <optgroup key={cat} label={cat}>
              {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          )
        );
      })}
    </select>
  );
}

export function LocationSelect({ id, value, onChange }: { id?: string; value: string; onChange: (l: string) => void }) {
  const locations = useLocations(value);
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {locations.map((l) => <option key={l}>{l}</option>)}
    </select>
  );
}

/** Orte aus den Einstellungen, dazu ein alter Ort, falls die Buchung noch einen hat */
function useLocations(current: string) {
  const { data } = useStore();
  return [...new Set([...data.settings.locations, NO_LOCATION, current])];
}

/** Ort der letzten Buchung vor oder an dem Tag */
export function useLastLocation(day: Day): string {
  const { entries, data } = useStore();
  return entries.findLast((e) => e.day <= day && e.location !== NO_LOCATION)?.location ?? data.settings.locations[0] ?? NO_LOCATION;
}

export function useLocationFor(day: Day) {
  const last = useLastLocation(day);
  return (c: CostCenter | undefined, current: string) => {
    if (c?.category === 'Abwesenheit') return NO_LOCATION;
    return current === NO_LOCATION ? last : current;
  };
}

export function EntryForm(props: {
  initial: EntryInput | Omit<EntryInput, 'costCenterId'>;
  editDay?: boolean;
  submit: (e: EntryInput) => string;
  onSubmit: (e: EntryInput) => void;
}) {
  const { data, entries, centers } = useStore();
  const [form, setForm] = useState(props.initial);
  const [hours, setHours] = useState<number | null | undefined>(props.initial.hours);
  const [centerId, setCenterId] = useState<number | null>('costCenterId' in props.initial ? props.initial.costCenterId : null);
  const locationFor = useLocationFor(form.day);
  const locations = useLocations(form.location);
  // Abwesenheiten stehen hinten, sonst verdrängen sie nach einem Urlaub die Projekte.
  const isAbsence = (c: CostCenter) => c.category === 'Abwesenheit';
  const used = recentCostCenters(entries, data.costCenters, form.day);
  const recent = [...used.filter((c) => !isAbsence(c)).slice(0, 5), ...used.filter(isAbsence).slice(0, 2)];
  const set = (patch: Partial<EntryInput>) => setForm((f) => ({ ...f, ...patch }));

  const pick = (id: number | null) => {
    setCenterId(id);
    if (id !== null) set({ location: locationFor(centers.get(id), form.location) });
  };
  const valid = typeof hours === 'number' && hours > 0 && hours <= 24 && centerId !== null && !!form.day;
  const entry = { ...form, hours: hours ?? 0, costCenterId: centerId ?? 0 };

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) props.onSubmit(entry);
      }}
    >
      {props.editDay && (
        <Labeled label="Datum">{(id) => <input id={id} type="date" required value={form.day} onChange={(e) => set({ day: e.target.value })} />}</Labeled>
      )}
      <fieldset>
        <legend>Stunden</legend>
        <div className="hours">
          {QUICK_HOURS.map((h) => (
            <button key={h} type="button" className={hours === h ? 'on' : ''} aria-pressed={hours === h} onClick={() => setHours(h)}>
              {h}
            </button>
          ))}
          <NumberInput label="Andere Stundenzahl" placeholder="andere" value={hours != null && QUICK_HOURS.includes(hours) ? null : hours} onChange={setHours} key={hours != null && QUICK_HOURS.includes(hours) ? 'quick' : 'own'} />
        </div>
      </fieldset>
      <fieldset>
        <legend>Kostenstelle</legend>
        <div className="chips" role="radiogroup" aria-label="Zuletzt genutzte Kostenstellen">
          {recent.map((c) => (
            <Chip key={c.id} radio on={c.id === centerId} onClick={() => pick(c.id)}>
              <CenterDot center={c} />
              {c.name}
            </Chip>
          ))}
        </div>
        <CostCenterSelect label="Alle Kostenstellen" placeholder={recent.length ? 'Alle Kostenstellen' : undefined} value={recent.some((c) => c.id === centerId) ? null : centerId} onChange={pick} />
      </fieldset>
      <fieldset>
        <legend>Ort</legend>
        <div className="chips" role="radiogroup" aria-label="Ort">
          {locations.map((l) => (
            <Chip key={l} radio on={form.location === l} onClick={() => set({ location: l })}>
              {l}
            </Chip>
          ))}
        </div>
      </fieldset>
      <Labeled label="Kommentar">
        {(id) => <input id={id} type="text" autoComplete="off" maxLength={2000} placeholder="optional" value={form.comment} onChange={(e) => set({ comment: e.target.value })} />}
      </Labeled>
      <Toggle label="Non Chargeable" on={form.nonChargeable} onChange={(nonChargeable) => set({ nonChargeable })} />
      <button className="btn primary" disabled={!valid}>
        {valid ? props.submit(entry) : centerId === null ? 'Kostenstelle wählen' : 'Stunden zwischen 0 und 24 eintragen'}
      </button>
    </form>
  );
}

export const hoursText = (h: number) => `${formatNumber(h)} h`;
