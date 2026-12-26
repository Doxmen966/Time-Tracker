import { Download, Search } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { addDays, dayRange, formatDay, isWeekend, shiftSpan, spanEnd, spanStart, type Day, type Span } from '../../shared/dates.ts';
import { budgets, formatNumber, formatPt, inRange, sumHours } from '../../shared/logic.ts';
import { CATEGORIES, HOURS_PER_DAY, NO_LOCATION, type Category, type Entry } from '../../shared/types.ts';
import { CATEGORY_LABEL, MonthChart } from '../components/charts.tsx';
import { CenterDot, colorStyle, useCenterColor } from '../components/color.tsx';
import { EntryList } from '../components/Entries.tsx';
import { Dot, Empty, Segmented, SpanPager } from '../components/ui.tsx';
import { useStore } from '../store.tsx';

const SPANS = [['week', 'Woche'], ['month', 'Monat'], ['quarter', 'Quartal'], ['year', 'Jahr']] as const;
type Dimension = 'center' | 'customer' | 'location';
const DIMENSIONS = [['center', 'Kostenstelle'], ['customer', 'Kunde'], ['location', 'Ort']] as const;

function useNames() {
  const { centers } = useStore();
  return (e: Entry, d: Dimension) =>
    d === 'center' ? centers.get(e.costCenterId)!.name : d === 'customer' ? centers.get(e.costCenterId)!.customer || 'Ohne Kunde' : e.location === NO_LOCATION ? 'Ohne Ort' : e.location;
}

function Breakdown({ entries, picked, onPick }: { entries: Entry[]; picked: string; onPick: (dimension: Dimension, name: string) => void }) {
  const { centers, data } = useStore();
  const { customerColors } = data.settings;
  const colorOf = useCenterColor();
  const nameOf = useNames();
  const [dim, setDim] = useState<Dimension>('center');
  const groups = new Map<string, { hours: number; category?: Category; style?: CSSProperties }>();
  for (const e of entries) {
    const name = nameOf(e, dim);
    const c = centers.get(e.costCenterId)!;
    const customerColor = customerColors[c.customer];
    const g = groups.get(name) ?? {
      hours: 0,
      category: dim === 'center' ? c.category : undefined,
      style: dim === 'center' ? colorOf(c).style : dim === 'customer' && customerColor ? colorStyle(customerColor) : undefined,
    };
    g.hours += e.hours;
    groups.set(name, g);
  }
  const list = [...groups].sort((a, b) => b[1].hours - a[1].hours);
  // Die Legende erklärt nur Kategorien, deren Farbe hier auch vorkommt.
  const legend = CATEGORIES.filter((c) => list.some(([, g]) => g.category === c && !g.style));
  const total = sumHours(entries);
  const max = list[0]?.[1].hours ?? 1;
  return (
    <section className="card">
      <div className="card-row wrap">
        <h2>Verteilung</h2>
        <Segmented label="Aufteilen nach" value={dim} options={DIMENSIONS} onChange={setDim} />
      </div>
      <ul className="bars">
        {list.map(([name, g]) => (
          <li key={name}>
            <button type="button" aria-pressed={picked === `${dim}:${name}`} onClick={() => onPick(dim, name)} title={`${name}: ${formatNumber(g.hours)} h, ${Math.round((g.hours / total) * 100)} %`}>
              <span className="bar-name">{name}</span>
              <span className="bar-track">
                <i data-cat={g.category ?? 'none'} style={{ ...g.style, width: `${(g.hours / max) * 100}%` }} />
              </span>
              <b>{formatPt(g.hours)}</b>
              <small>{Math.round((g.hours / total) * 100)} %</small>
            </button>
          </li>
        ))}
      </ul>
      {legend.length > 0 && (
        <p className="legend">
          {legend.map((c) => (
            <span key={c}>
              <Dot category={c} /> {CATEGORY_LABEL[c]}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

function Budgets() {
  const { entries, data, today } = useStore();
  const list = budgets(entries, data.costCenters, today);
  return (
    <section className="card">
      <h2>Budget</h2>
      {!list.length && (
        <p className="note">
          Noch keine aktive Kostenstelle hat ein Budget. Trage es unter <a href="#/kostenstellen">Kostenstellen</a> ein.
        </p>
      )}
      {list.map((b) => {
        const budget = b.costCenter.budgetDays!;
        const share = (b.booked + b.planned) / budget;
        const state = share > 1 ? 'over' : share > 0.85 ? 'near' : '';
        const width = (d: number) => `${Math.min(100, (d / Math.max(budget, b.booked + b.planned)) * 100)}%`;
        return (
          <a key={b.costCenter.id} className="budget" href={`#/kostenstellen/${b.costCenter.id}`}>
            <span className="budget-head">
              <span>
                <CenterDot center={b.costCenter} /> {b.costCenter.name}
              </span>
              <b className={state}>{b.rest < 0 ? `${formatNumber(-b.rest)} PT zu viel` : `${formatNumber(b.rest)} PT frei`}</b>
            </span>
            <span className={`meter ${state}`}>
              <i style={{ width: width(b.booked) }} />
              {b.planned > 0 && <i className="planned" style={{ width: width(b.planned) }} />}
            </span>
            <small>
              {formatNumber(b.booked)} von {formatNumber(budget)} PT gebucht{b.planned > 0 && `, ${formatNumber(b.planned)} PT vorgemerkt`}
              {b.costCenter.budgetTo && `, läuft bis ${formatDay(b.costCenter.budgetTo, { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </small>
          </a>
        );
      })}
    </section>
  );
}

function BookingList({ entries, filter, onClear }: { entries: Entry[]; filter: { dimension: Dimension; name: string } | null; onClear: () => void }) {
  const nameOf = useNames();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const q = query.trim().toLowerCase();
  const hits = entries
    .filter((e) => !filter || nameOf(e, filter.dimension) === filter.name)
    .filter((e) => !q || [e.comment, nameOf(e, 'center'), nameOf(e, 'customer'), e.location].some((t) => t.toLowerCase().includes(q)))
    .reverse();
  return (
    <section className="card">
      <div className="card-row">
        <h2>Buchungen</h2>
        <span className="total">
          {hits.length} · <b>{formatPt(sumHours(hits))}</b>
        </span>
      </div>
      {filter && (
        <button type="button" className="chip on" onClick={onClear}>
          {filter.name} ×
        </button>
      )}
      <label className="search">
        <Search size={18} />
        <input type="search" placeholder="Kommentar, Kostenstelle, Kunde oder Ort" aria-label="Buchungen durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {hits.length ? <EntryList entries={hits.slice(0, limit)} dated /> : <p className="note">Nichts gefunden.</p>}
      {hits.length > limit && (
        <button type="button" className="add-row" onClick={() => setLimit(limit + 100)}>
          Mehr zeigen
        </button>
      )}
    </section>
  );
}

export function StatsPage() {
  const { entries, centers, data, today } = useStore();
  const [span, setSpan] = useState<Span>('month');
  const [day, setDay] = useState<Day>(today);
  const [filter, setFilter] = useState<{ dimension: Dimension; name: string } | null>(null);
  const from = spanStart(day, span);
  const to = spanEnd(day, span);
  const list = useMemo(() => inRange(entries, from, to), [entries, from, to]);
  const hours = (c: Category) => sumHours(list.filter((e) => centers.get(e.costCenterId)?.category === c));
  const total = sumHours(list);
  const target = dayRange(from, to).filter((d) => !isWeekend(d)).length * data.settings.targetHours;
  const nonChargeable = sumHours(list.filter((e) => e.nonChargeable));

  const months = useMemo(() => {
    const last = span === 'year' ? `${from.slice(0, 4)}-12-01` : spanStart(to, 'month');
    return Array.from({ length: 12 }, (_, i) => {
      const month = shiftSpan(last, 'month', i - 11);
      const own = inRange(entries, month, addDays(shiftSpan(month, 'month', 1), -1));
      const days = Object.fromEntries(CATEGORIES.map((c) => [c, sumHours(own.filter((e) => centers.get(e.costCenterId)?.category === c)) / HOURS_PER_DAY]));
      return { month, days: days as Record<Category, number> };
    });
  }, [entries, centers, span, from, to]);

  if (!entries.length) return <Empty title="Noch nichts auszuwerten">Sobald du Zeiten gebucht hast, siehst du hier Summen, Verlauf und Budgets.</Empty>;

  return (
    <>
      <header className="page-head wide-head">
        <h1>Auswertung</h1>
        <Segmented label="Zeitraum" value={span} options={SPANS} onChange={setSpan} />
        <SpanPager span={span} day={day} onChange={setDay} />
      </header>
      <section className="summary">
        <div className="hero">
          <strong>{formatNumber(total / HOURS_PER_DAY)}</strong>
          <span>
            PT gebucht
            <small>
              {formatNumber(total)} von {formatNumber(target)} h Soll
            </small>
          </span>
        </div>
        {CATEGORIES.map((c) => (
          <div key={c} className="tile">
            <span>
              <Dot category={c} /> {CATEGORY_LABEL[c]}
            </span>
            <strong>{formatPt(hours(c))}</strong>
          </div>
        ))}
        {nonChargeable > 0 && (
          <div className="tile">
            <span>Non Chargeable</span>
            <strong>{formatPt(nonChargeable)}</strong>
          </div>
        )}
      </section>
      <div className="columns even">
        <div>
          {list.length ? (
            <Breakdown
              entries={list}
              picked={filter ? `${filter.dimension}:${filter.name}` : ''}
              onPick={(dimension, name) => setFilter((f) => (f?.name === name && f.dimension === dimension ? null : { dimension, name }))}
            />
          ) : (
            <section className="card">
              <p className="note">In diesem Zeitraum gibt es keine Buchungen.</p>
            </section>
          )}
          {list.length > 0 && <BookingList key={from + span} entries={list} filter={filter} onClear={() => setFilter(null)} />}
        </div>
        <div>
          <section className="card">
            <h2>Verlauf in PT je Monat</h2>
            <MonthChart
              data={months}
              selected={span === 'month' ? from : null}
              onPick={(m) => {
                setSpan('month');
                setDay(m);
              }}
            />
          </section>
          <Budgets />
          <section className="card">
            <h2>Export</h2>
            <p className="note">
              {formatDay(from, { day: 'numeric', month: 'long', year: 'numeric' })} bis {formatDay(to, { day: 'numeric', month: 'long', year: 'numeric' })}. Excel enthält alle Buchungen und je Monat ein Timesheet.
            </p>
            <div className="actions">
              <a className="btn" href={`/api/export.xlsx?from=${from}&to=${to}`} download>
                <Download size={20} /> Excel
              </a>
              <a className="btn" href={`/api/export.csv?from=${from}&to=${to}`} download>
                <Download size={20} /> CSV
              </a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
