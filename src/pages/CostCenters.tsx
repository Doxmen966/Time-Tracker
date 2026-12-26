import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { formatNumber, sumHours } from '../../shared/logic.ts';
import { CATEGORIES, HOURS_PER_DAY, type CostCenter, type CostCenterInput } from '../../shared/types.ts';
import { api } from '../api.ts';
import { CenterDot } from '../components/color.tsx';
import { ConfirmButton, Empty, Labeled, NumberInput, PageHead, Segmented, Toggle } from '../components/ui.tsx';
import { back } from '../router.ts';
import { useStore } from '../store.tsx';

const CATEGORY_OPTIONS = CATEGORIES.map((c) => [c, c] as const);

function Group({ title, list }: { title: string; list: CostCenter[] }) {
  const { entries } = useStore();
  if (!list.length) return null;
  return (
    <section className="card">
      <h2>{title}</h2>
      {list.map((c) => (
        <a key={c.id} className="list-row" href={`#/kostenstellen/${c.id}`}>
          <CenterDot center={c} />
          <span>
            {c.name}
            <small>{[c.customer, c.budgetDays && `Budget ${formatNumber(c.budgetDays)} PT`].filter(Boolean).join(' · ')}</small>
          </span>
          <small>{formatNumber(sumHours(entries.filter((e) => e.costCenterId === c.id)) / HOURS_PER_DAY)} PT</small>
          <ChevronRight size={18} />
        </a>
      ))}
    </section>
  );
}

export function CostCentersPage() {
  const { data } = useStore();
  const active = data.costCenters.filter((c) => c.active);
  return (
    <div className="narrow">
      <PageHead title="Kostenstellen" parent="einstellungen">
        <a className="btn primary small" href="#/kostenstellen/neu">
          <Plus size={18} /> Neu
        </a>
      </PageHead>
      {!data.costCenters.length && <Empty title="Noch keine Kostenstellen">Lege die erste an oder übernimm sie in den Einstellungen aus Obsidian.</Empty>}
      {CATEGORIES.map((cat) => <Group key={cat} title={cat} list={active.filter((c) => c.category === cat)} />)}
      <Group title="Inaktiv" list={data.costCenters.filter((c) => !c.active)} />
    </div>
  );
}

const EMPTY: CostCenterInput = { name: '', category: 'Projekt', customer: '', budgetDays: null, budgetFrom: null, budgetTo: null, active: true };

export function CostCenterPage({ id }: { id: string }) {
  const { data, entries, centers, act } = useStore();
  const existing = centers.get(Number(id));
  const [form, setForm] = useState<CostCenterInput>(existing ?? EMPTY);
  const [budget, setBudget] = useState<number | null | undefined>(form.budgetDays);
  const set = (patch: Partial<CostCenterInput>) => setForm((f) => ({ ...f, ...patch }));
  const customers = [...new Set(data.costCenters.map((c) => c.customer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const used = entries.some((e) => e.costCenterId === existing?.id);

  if (!existing && id !== 'neu') return <Empty title="Diese Kostenstelle gibt es nicht mehr" />;
  const save = async () => {
    const body = { ...form, budgetDays: budget ?? null };
    if (await act(() => api(existing ? 'PUT' : 'POST', existing ? `/cost-centers/${id}` : '/cost-centers', body), 'Gespeichert')) back('kostenstellen');
  };

  return (
    <div className="narrow">
      <PageHead title={existing ? 'Kostenstelle' : 'Neue Kostenstelle'} parent="kostenstellen" />
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Labeled label="Nummer und Name" hint="Zum Beispiel ABC012 Wartung 2027">
          {(i) => <input id={i} type="text" required maxLength={120} autoComplete="off" value={form.name} onChange={(e) => set({ name: e.target.value })} />}
        </Labeled>
        <fieldset>
          <legend>Kategorie</legend>
          <Segmented label="Kategorie" value={form.category} options={CATEGORY_OPTIONS} onChange={(category) => set({ category })} />
        </fieldset>
        <Labeled label="Kunde">
          {(i) => (
            <>
              <input id={i} type="text" list="customers" maxLength={120} autoComplete="off" value={form.customer} onChange={(e) => set({ customer: e.target.value })} />
              <datalist id="customers">{customers.map((c) => <option key={c} value={c} />)}</datalist>
            </>
          )}
        </Labeled>
        <Labeled label="Budget in PT (1 PT = 8 h)" hint="Leer lassen, wenn es keines gibt. Mit Zeitraum zählen nur Buchungen darin.">
          {(i) => <NumberInput id={i} value={budget} onChange={setBudget} />}
        </Labeled>
        <div className="two">
          <Labeled label="Budget ab">{(i) => <input id={i} type="date" value={form.budgetFrom ?? ''} onChange={(e) => set({ budgetFrom: e.target.value || null })} />}</Labeled>
          <Labeled label="Budget bis">{(i) => <input id={i} type="date" value={form.budgetTo ?? ''} onChange={(e) => set({ budgetTo: e.target.value || null })} />}</Labeled>
        </div>
        <Toggle label="Aktiv" hint="Inaktive stehen nicht mehr zur Auswahl, ihre Buchungen bleiben." on={form.active} onChange={(active) => set({ active })} />
        <button className="btn primary" disabled={!form.name.trim() || budget === undefined || budget === 0}>Speichern</button>
      </form>
      {existing && !used && (
        <ConfirmButton label="Kostenstelle löschen" confirm="Wirklich löschen?" onConfirm={() => void act(() => api('DELETE', `/cost-centers/${id}`), 'Gelöscht').then((ok) => ok && back('kostenstellen'))} />
      )}
    </div>
  );
}
