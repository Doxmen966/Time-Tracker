import { useState, type ReactNode } from 'react';
import { formatDay, type Day } from '../../shared/dates.ts';
import { formatNumber } from '../../shared/logic.ts';
import { CATEGORIES, type Category } from '../../shared/types.ts';
import { Dot } from './ui.tsx';

export const CATEGORY_LABEL: Record<Category, string> = { Projekt: 'Projekt', Intern: 'Intern', Abwesenheit: 'Abwesend' };

/** Datentabelle zu einem Diagramm. Die Zeilen entstehen erst beim Aufklappen. */
export function TableView({ head, rows }: { head: string[]; rows: () => ReactNode[][] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="table-view" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Als Tabelle</summary>
      {open && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows().map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

export interface MonthBar {
  month: Day;
  /** Tage je Kategorie */
  days: Record<Category, number>;
}

/** Gestapelte Säulen je Monat. Antippen öffnet den Monat. */
export function MonthChart({ data, selected, onPick }: { data: MonthBar[]; selected: Day | null; onPick: (month: Day) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const sum = (b: MonthBar) => CATEGORIES.reduce((s, c) => s + b.days[c], 0);
  const top = Math.max(5, Math.ceil(Math.max(...data.map(sum)) / 5) * 5);
  const ticks = Array.from({ length: top / 5 + 1 }, (_, i) => i * 5);
  const h = hover === null ? null : data[hover];
  const month = (d: Day, long = false) => formatDay(d, long ? { month: 'long', year: 'numeric' } : { month: 'short' }).replace('.', '');
  return (
    <>
      <p className="legend">
        {CATEGORIES.map((c) => (
          <span key={c}>
            <Dot category={c} /> {CATEGORY_LABEL[c]}
          </span>
        ))}
      </p>
      <div className="month-chart" onPointerLeave={() => setHover(null)}>
        <div className="plot">
          {ticks.map((t) => (
            <i key={t} className="gridline" style={{ bottom: `${(t / top) * 100}%` }}>
              <small>{t}</small>
            </i>
          ))}
          {data.map((b, i) => (
            <button
              key={b.month}
              type="button"
              className="column"
              aria-pressed={b.month === selected}
              aria-label={`${month(b.month, true)}: ${CATEGORIES.map((c) => `${CATEGORY_LABEL[c]} ${formatNumber(b.days[c])} PT`).join(', ')}`}
              onPointerEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onPick(b.month)}
            >
              {CATEGORIES.map((c) => b.days[c] > 0 && <i key={c} data-cat={c} style={{ height: `${(b.days[c] / top) * 100}%` }} />)}
            </button>
          ))}
          {h && (
            <div className="tooltip" style={{ left: `${Math.min(80, Math.max(20, ((hover! + 0.5) / data.length) * 100))}%` }}>
              <span>{month(h.month, true)}</span>
              {CATEGORIES.filter((c) => h.days[c] > 0).map((c) => (
                <span key={c}>
                  <Dot category={c} /> <b>{formatNumber(h.days[c])} PT</b> {CATEGORY_LABEL[c]}
                </span>
              ))}
              {!sum(h) && <span>Keine Buchungen</span>}
            </div>
          )}
        </div>
        <div className="x-axis" aria-hidden="true">
          {data.map((b, i) => (
            <small key={b.month}>
              {month(b.month)}
              {(i === 0 || b.month.endsWith('-01-01')) && <em>{b.month.slice(0, 4)}</em>}
            </small>
          ))}
        </div>
      </div>
      <TableView
        head={['Monat', ...CATEGORIES.map((c) => `${CATEGORY_LABEL[c]} (PT)`), 'Summe (PT)']}
        rows={() => data.map((b) => [month(b.month, true), ...CATEGORIES.map((c) => formatNumber(b.days[c])), formatNumber(sum(b))])}
      />
    </>
  );
}
