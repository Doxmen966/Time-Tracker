import { CalendarRange, ListPlus, Plus } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { WEEKDAYS, addDays, dayRange, formatDay, isWeekend, shiftSpan, spanEnd, spanLabel, spanStart, weekday, type Day } from '../../shared/dates.ts';
import { fillDays, formatNumber, gridRows, hoursByDay, inRange, rowKey, sumHours, type GridRow, type RowKey } from '../../shared/logic.ts';
import { HOURS_PER_DAY, NO_LOCATION, type Batch, type Entry } from '../../shared/types.ts';
import { parseNumber } from '../../shared/validate.ts';
import { CenterDot, useCenterColor } from '../components/color.tsx';
import { CostCenterSelect, LocationSelect, hoursText, useLastLocation, useLocationFor } from '../components/EntryForm.tsx';
import { Chip, Labeled, Modal, NumberInput, Segmented, SpanPager, Toggle } from '../components/ui.tsx';
import { go } from '../router.ts';
import { useStore } from '../store.tsx';

type View = 'week' | 'month';
const NARROW = '(max-width: 760px)';

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const m = matchMedia(NARROW);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** Was in einer Zelle ankommt: null leert sie, sonst gelten genau diese Stunden. */
function cellChange(row: RowKey, day: Day, list: Entry[], hours: number | null): Batch {
  const [e] = list;
  if (hours === null || hours === 0) return { remove: list.map((x) => x.id) };
  if (!e) return { create: [{ day, hours, costCenterId: row.costCenterId, location: row.location, nonChargeable: row.nonChargeable, comment: '' }] };
  return e.hours === hours ? {} : { update: [{ ...e, hours }] };
}
const isEmpty = (b: Batch) => !b.create?.length && !b.update?.length && !b.remove?.length;
const validHours = (n: number | null | undefined) => n === null || (typeof n === 'number' && n <= 24);

function Cell(p: { row: GridRow; day: Day; label: string; r: number; c: number; onPaste: (text: string, r: number, c: number) => boolean }) {
  const { mutate, toast } = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const list = p.row.cells.get(p.day) ?? [];
  const total = sumHours(list);
  const several = list.length > 1;
  const comment = list.map((e) => e.comment).filter(Boolean).join(' · ');

  const commit = () => {
    if (draft === null) return;
    const n = parseNumber(draft);
    setDraft(null);
    if (!validHours(n)) return toast(`„${draft}“ ist keine gültige Stundenzahl.`);
    const change = cellChange(p.row, p.day, list, n!);
    if (isEmpty(change)) return;
    // Beim Leeren ginge ein Kommentar mit verloren, deshalb lässt es sich zurücknehmen.
    void mutate(change, change.remove ? 'Buchung gelöscht' : undefined);
  };
  const move = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const atStart = el.selectionStart === 0;
    const atEnd = el.selectionEnd === el.value.length;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], Enter: [e.shiftKey ? -1 : 1, 0], ArrowLeft: atStart ? [0, -1] : null, ArrowRight: atEnd ? [0, 1] : null }[e.key];
    if (e.key === 'Escape') setDraft(null);
    if (!step) return;
    e.preventDefault();
    const next = el.closest('table')!.querySelector<HTMLInputElement>(`[data-cell="${p.r + step[0]}/${p.c + step[1]}"]`);
    if (next) next.focus();
    else if (e.key === 'Enter') commit();
  };

  return (
    <input
      className={`cell ${comment ? 'has-comment' : ''}`}
      data-cell={`${p.r}/${p.c}`}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      enterKeyHint="next"
      aria-label={p.label}
      title={several ? `${list.length} Buchungen, zum Ändern antippen` : comment || undefined}
      readOnly={several}
      value={draft ?? (total ? formatNumber(total) : '')}
      onFocus={(e) => e.target.select()}
      onClick={() => several && go(`tag/${p.day}`)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={move}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text');
        if (/[\t\n]/.test(text.trim()) && p.onPaste(text, p.r, p.c)) e.preventDefault();
      }}
    />
  );
}

function RowTitle({ row }: { row: GridRow }) {
  const { centers } = useStore();
  const c = centers.get(row.costCenterId);
  return (
    <span className="row-title">
      <CenterDot center={c} />
      <span>
        {c?.name}
        <small>
          {row.location === NO_LOCATION ? '–' : row.location}
          {row.nonChargeable && <em> · Non Chargeable</em>}
        </small>
      </span>
    </span>
  );
}

function Grid({ days, rows, compact }: { days: Day[]; rows: GridRow[]; compact: boolean }) {
  const { data, centers, today, holiday, mutate, toast } = useStore();
  const colorOf = useCenterColor();
  const target = data.settings.targetHours;
  const all = rows.flatMap((r) => [...r.cells.values()].flat());
  const totals = hoursByDay(all);
  const total = sumHours(all);
  const scroller = useRef<HTMLDivElement>(null);
  const cls = (d: Day) => `${isWeekend(d) || holiday(d) ? 'we' : ''} ${d === today ? 'now' : ''}`;

  // Am Handy steht der Monat sonst immer am Ersten.
  const hasToday = days.includes(today);
  useEffect(() => {
    const box = scroller.current;
    const th = box?.querySelector<HTMLElement>('th.now');
    if (box && th && box.scrollWidth > box.clientWidth) box.scrollLeft = th.offsetLeft - box.clientWidth / 2 - 40;
  }, [hasToday, days[0]]);

  const paste = (text: string, r: number, c: number): boolean => {
    const batch: Required<Batch> = { create: [], update: [], remove: [] };
    let skipped = 0;
    text.replace(/\r?\n$/, '').split(/\r?\n/).forEach((line, i) =>
      line.split('\t').forEach((raw, j) => {
        const row = rows[r + i];
        const day = days[c + j];
        const n = parseNumber(raw);
        const list = row?.cells.get(day) ?? [];
        if (!row || !day || !validHours(n) || list.length > 1) return void skipped++;
        const change = cellChange(row, day, list, n!);
        batch.create.push(...(change.create ?? []));
        batch.update.push(...(change.update ?? []));
        batch.remove.push(...(change.remove ?? []));
      }),
    );
    if (isEmpty(batch)) toast('In der Zwischenablage stehen hier keine neuen Stunden.');
    else void mutate(batch, skipped ? `Eingefügt, ${skipped} Felder passten nicht` : 'Eingefügt');
    return true;
  };

  const cells = (row: GridRow, r: number) =>
    days.map((d, c) => {
      return (
        <td key={d} className={cls(d)} {...(row.cells.has(d) && colorOf(centers.get(row.costCenterId)))}>
          <Cell row={row} day={d} r={r} c={c} onPaste={paste} label={`${centers.get(row.costCenterId)?.name}, ${row.location}, ${formatDay(d, { weekday: 'long', day: 'numeric', month: 'long' })}`} />
        </td>
      );
    });

  return (
    <div className="grid-scroll" ref={scroller}>
      <table className={`timesheet ${compact ? 'compact' : ''} ${days.length > 7 ? 'month' : ''}`}>
        <thead>
          <tr>
            {!compact && <th className="stick">Kostenstelle</th>}
            {days.map((d) => (
              <th key={d} className={cls(d)} title={holiday(d)}>
                <a href={`#/tag/${d}`} aria-label={[formatDay(d, { weekday: 'long', day: 'numeric', month: 'long' }), holiday(d)].filter(Boolean).join(', ')}>
                  <small>{WEEKDAYS[weekday(d)]}</small>
                  <span className={holiday(d) && 'holiday'}>{Number(d.slice(8))}</span>
                </a>
              </th>
            ))}
            <th className="num">Σ h</th>
            {!compact && <th className="num">PT</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <Fragment key={row.key}>
              {compact && (
                <tr className="title-row">
                  <th colSpan={days.length + 1} scope="colgroup">
                    <RowTitle row={row} />
                  </th>
                </tr>
              )}
              <tr>
                {!compact && (
                  <th className="stick" scope="row">
                    <RowTitle row={row} />
                  </th>
                )}
                {cells(row, r)}
                <td className="num strong">{row.total ? formatNumber(row.total) : ''}</td>
                {!compact && <td className="num">{row.total ? formatNumber(row.total / HOURS_PER_DAY) : ''}</td>}
              </tr>
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr>
            {!compact && <th className="stick" scope="row">Summe</th>}
            {days.map((d) => {
              const h = totals.get(d) ?? 0;
              // Wie auf der Obsidian-Seite „Buchung“: Abweichung vom Soll und Buchung am Wochenende. Künftige leere Tage sind kein Fehler.
              const off = isWeekend(d) ? h > 0 : h > 0 ? h !== target : d <= today;
              return (
                <td key={d} className={`${cls(d)} ${off ? 'off' : ''}`} title={off ? `Soll ${isWeekend(d) ? 0 : formatNumber(target)} h` : undefined}>
                  {h ? formatNumber(h) : off ? '0' : ''}
                </td>
              );
            })}
            <td className="num strong">{formatNumber(total)}</td>
            {!compact && <td className="num">{formatNumber(total / HOURS_PER_DAY)}</td>}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function AddRow({ day, onAdd, onClose }: { day: Day; onAdd: (r: RowKey) => void; onClose: () => void }) {
  const { centers } = useStore();
  const [centerId, setCenterId] = useState<number | null>(null);
  const [location, setLocation] = useState(useLastLocation(day));
  const [nonChargeable, setNonChargeable] = useState(false);
  const locationFor = useLocationFor(day);
  return (
    <Modal title="Zeile hinzufügen" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (centerId !== null) onAdd({ costCenterId: centerId, location, nonChargeable });
        }}
      >
        <Labeled label="Kostenstelle">
          {(id) => (
            <CostCenterSelect
              id={id}
              value={centerId}
              onChange={(v) => {
                setCenterId(v);
                if (v !== null) setLocation(locationFor(centers.get(v), location));
              }}
            />
          )}
        </Labeled>
        <Labeled label="Ort">{(id) => <LocationSelect id={id} value={location} onChange={setLocation} />}</Labeled>
        <Toggle label="Non Chargeable" on={nonChargeable} onChange={setNonChargeable} />
        <button className="btn primary" disabled={centerId === null}>Hinzufügen</button>
      </form>
    </Modal>
  );
}

function FillDialog({ start, onClose }: { start: Day; onClose: () => void }) {
  const { entries, centers, data, holiday, mutate } = useStore();
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(start);
  const [hours, setHours] = useState<number | null | undefined>(data.settings.targetHours);
  const [centerId, setCenterId] = useState<number | null>(null);
  const [location, setLocation] = useState(useLastLocation(start));
  const [nonChargeable, setNonChargeable] = useState(false);
  const [comment, setComment] = useState('');
  const [weekdays, setWeekdays] = useState([0, 1, 2, 3, 4]);
  const [skipBooked, setSkipBooked] = useState(true);
  const [skipHolidays, setSkipHolidays] = useState(true);
  const locationFor = useLocationFor(start);

  const tooLong = !!from && !!to && to > addDays(from, 730);
  const { days, skipped } = from && to && !tooLong ? fillDays({ from, to, weekdays, skipBooked, isHoliday: skipHolidays ? (d) => !!holiday(d) : undefined }, entries, weekday) : { days: [], skipped: 0 };
  const valid = !!hours && hours <= 24 && centerId !== null && days.length > 0;
  const dayCount = (n: number) => (n === 1 ? '1 Tag' : `${n} Tage`);

  return (
    <Modal title="Zeitraum füllen" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          void mutate(
            { create: days.map((day) => ({ day, hours: hours!, costCenterId: centerId!, location, nonChargeable, comment: comment.trim() })) },
            `${dayCount(days.length)} gebucht`,
          );
          onClose();
        }}
      >
        <div className="two">
          <Labeled label="Von">
            {(id) => (
              <input
                id={id}
                type="date"
                required
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (e.target.value > to) setTo(e.target.value);
                }}
              />
            )}
          </Labeled>
          <Labeled label="Bis">{(id) => <input id={id} type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />}</Labeled>
        </div>
        <Labeled label="Kostenstelle">
          {(id) => (
            <CostCenterSelect
              id={id}
              value={centerId}
              onChange={(v) => {
                setCenterId(v);
                if (v !== null) setLocation(locationFor(centers.get(v), location));
              }}
            />
          )}
        </Labeled>
        <div className="two">
          <Labeled label="Stunden pro Tag">{(id) => <NumberInput id={id} value={hours} onChange={setHours} />}</Labeled>
          <Labeled label="Ort">{(id) => <LocationSelect id={id} value={location} onChange={setLocation} />}</Labeled>
        </div>
        <fieldset>
          <legend>Wochentage</legend>
          <div className="chips weekdays">
            {WEEKDAYS.map((w, i) => (
              <Chip key={w} on={weekdays.includes(i)} onClick={() => setWeekdays((l) => (l.includes(i) ? l.filter((x) => x !== i) : [...l, i]))}>
                {w}
              </Chip>
            ))}
          </div>
        </fieldset>
        <Labeled label="Kommentar">{(id) => <input id={id} type="text" autoComplete="off" maxLength={2000} placeholder="optional" value={comment} onChange={(e) => setComment(e.target.value)} />}</Labeled>
        <Toggle label="Tage mit Buchungen auslassen" on={skipBooked} onChange={setSkipBooked} />
        <Toggle label="Feiertage auslassen" on={skipHolidays} onChange={setSkipHolidays} />
        <Toggle label="Non Chargeable" on={nonChargeable} onChange={setNonChargeable} />
        <p className="note" role="status">
          {tooLong
            ? 'Höchstens zwei Jahre auf einmal.'
            : days.length
              ? `Bucht ${dayCount(days.length)}${hours ? ` mit zusammen ${hoursText(days.length * hours)}` : ''}.`
              : 'In diesem Zeitraum gibt es keinen passenden Tag.'}
          {skipped > 0 && ` ${dayCount(skipped)} ${skipped === 1 ? 'hat' : 'haben'} schon Buchungen und ${skipped === 1 ? 'bleibt' : 'bleiben'} unverändert.`}
        </p>
        <button className="btn primary" disabled={!valid}>
          {centerId === null ? 'Kostenstelle wählen' : `${dayCount(days.length)} buchen`}
        </button>
      </form>
    </Modal>
  );
}

export function TablePage() {
  const { entries, data, centers, today, toast } = useStore();
  const narrow = useNarrow();
  const [chosen, setChosen] = useState<View | null>(null);
  const view: View = chosen ?? (narrow ? 'week' : 'month');
  const [day, setDay] = useState(today);
  const [extra, setExtra] = useState<Record<string, RowKey[]>>({});
  const [dialog, setDialog] = useState<'row' | 'fill' | null>(null);

  const start = spanStart(day, view);
  const end = spanEnd(day, view);
  const days = useMemo(() => dayRange(start, end), [start, end]);
  const slot = `${view}${start}`;
  const rows = useMemo(() => gridRows(inRange(entries, start, end), data.costCenters, extra[slot]), [entries, start, end, data.costCenters, extra, slot]);

  const addRows = (list: RowKey[]) => setExtra((x) => ({ ...x, [slot]: [...(x[slot] ?? []), ...list] }));
  const previous = shiftSpan(day, view, -1);
  const copyRows = () => {
    const have = new Set(rows.map((r) => r.key));
    const list = gridRows(inRange(entries, previous, addDays(start, -1)), data.costCenters).filter((r) => {
      const c = centers.get(r.costCenterId);
      return c?.active && c.category !== 'Abwesenheit' && !have.has(rowKey(r));
    });
    if (list.length) addRows(list.map(({ costCenterId, location, nonChargeable }) => ({ costCenterId, location, nonChargeable })));
    else toast(`Aus „${spanLabel(previous, view)}“ kommen keine weiteren Zeilen dazu.`);
  };

  return (
    <>
      <header className="page-head wide-head">
        <h1>Tabelle</h1>
        <Segmented label="Ansicht" value={view} options={[['week', 'Woche'], ['month', 'Monat']]} onChange={setChosen} />
        <SpanPager span={view} day={day} onChange={setDay} />
      </header>
      {rows.length ? (
        <Grid key={slot} days={days} rows={rows} compact={narrow && view === 'week'} />
      ) : (
        <p className="grid-empty">Noch keine Buchungen in diesem Zeitraum. Füge eine Zeile hinzu und trage die Stunden direkt ein.</p>
      )}
      <div className="actions">
        <button type="button" className="btn" onClick={() => setDialog('row')}>
          <Plus size={20} /> Zeile
        </button>
        <button type="button" className="btn" onClick={copyRows}>
          <ListPlus size={20} /> {view === 'week' ? 'Zeilen der Vorwoche' : 'Zeilen vom Vormonat'}
        </button>
        <button type="button" className="btn" onClick={() => setDialog('fill')}>
          <CalendarRange size={20} /> Zeitraum füllen
        </button>
      </div>
      <p className="note">
        Stunden direkt eintragen, leeren löscht die Buchung. Rot heißt: Werktag mit mehr oder weniger als {formatNumber(data.settings.targetHours)} h oder Buchung am Wochenende.
        {!narrow && ' Mit den Pfeiltasten geht es von Feld zu Feld, Bereiche aus Excel lassen sich einfügen.'}
      </p>
      {dialog === 'row' && (
        <AddRow
          day={end}
          onClose={() => setDialog(null)}
          onAdd={(r) => {
            addRows([r]);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'fill' && <FillDialog start={start <= today && today <= end ? today : start} onClose={() => setDialog(null)} />}
    </>
  );
}
