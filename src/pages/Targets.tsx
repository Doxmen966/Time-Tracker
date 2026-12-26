import { Copy, Plus, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { WEEKDAYS, dayRange, formatDay, isWeekend, shiftSpan, spanEnd, spanLabel, spanStart, weekday, type Day } from '../../shared/dates.ts';
import { distribute, freeDays, holidayCenter, isHalfHoliday, targetStatus, type TargetStatus } from '../../shared/distribute.ts';
import { formatNumber, formatPt, inRange, round, sumHours } from '../../shared/logic.ts';
import { HOURS_PER_DAY, NO_LOCATION, type EntryInput, type Target } from '../../shared/types.ts';
import { api } from '../api.ts';
import { CenterDot, useCenterColor } from '../components/color.tsx';
import { CostCenterSelect, LocationSelect, hoursText, useLastLocation, useLocationFor } from '../components/EntryForm.tsx';
import { ConfirmButton, Labeled, Modal, NumberInput, Segmented, SpanPager, Toggle } from '../components/ui.tsx';
import { useStore } from '../store.tsx';

type Unit = 'pt' | 'h';
const UNIT = 'zeiten-vorgabe-einheit';

function TargetDialog({ month, target, taken, onClose }: { month: Day; target: Target | null; taken: number[]; onClose: () => void }) {
  const { centers, entries, act } = useStore();
  const end = spanEnd(month, 'month');
  const [centerId, setCenterId] = useState<number | null>(target?.costCenterId ?? null);
  const [unit, setUnit] = useState<Unit>(() => (localStorage.getItem(UNIT) === 'h' ? 'h' : 'pt'));
  const [hours, setHours] = useState<number | null | undefined>(target?.hours ?? null);
  const lastLocation = useLastLocation(end);
  const [location, setLocation] = useState(target?.location ?? lastLocation);
  const [nonChargeable, setNonChargeable] = useState(target?.nonChargeable ?? false);
  const locationFor = useLocationFor(end);
  const factor = unit === 'pt' ? HOURS_PER_DAY : 1;
  const duplicate = !target && centerId !== null && taken.includes(centerId);
  const valid = centerId !== null && !duplicate && !!hours && hours <= 744;

  const pick = (id: number | null) => {
    setCenterId(id);
    if (id === null) return;
    // Ort und Non Chargeable wie bei der letzten Buchung auf diese Kostenstelle
    const last = entries.findLast((e) => e.costCenterId === id);
    setLocation(last?.location ?? locationFor(centers.get(id), location));
    setNonChargeable(last?.nonChargeable ?? false);
  };

  return (
    <Modal title={target ? centers.get(target.costCenterId)!.name : 'Neue Vorgabe'} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          const t: Target = { month, costCenterId: centerId!, hours: hours!, location, nonChargeable };
          if (await act(() => api('POST', '/targets', { targets: [t] }), 'Vorgabe gespeichert')) onClose();
        }}
      >
        {!target && <Labeled label="Kostenstelle">{(id) => <CostCenterSelect id={id} value={centerId} onChange={pick} />}</Labeled>}
        <div className="two">
          <Labeled label={`Vorgabe für ${spanLabel(month, 'month')}`} hint={hours ? (unit === 'pt' ? hoursText(hours) : formatPt(hours)) : undefined}>
            {(id) => <NumberInput key={unit} id={id} value={hours == null ? hours : round(hours / factor)} onChange={(n) => setHours(n == null ? n : round(n * factor))} />}
          </Labeled>
          <div className="labeled">
            <span className="label">Einheit</span>
            <Segmented
              label="Einheit"
              value={unit}
              options={[['pt', 'PT'], ['h', 'Stunden']]}
              onChange={(u) => {
                setUnit(u);
                localStorage.setItem(UNIT, u);
              }}
            />
          </div>
        </div>
        <Labeled label="Ort" hint="Gilt für die Buchungen, die beim Verteilen entstehen.">{(id) => <LocationSelect id={id} value={location} onChange={setLocation} />}</Labeled>
        <Toggle label="Non Chargeable" on={nonChargeable} onChange={setNonChargeable} />
        {duplicate && <p className="error" role="alert">Für diese Kostenstelle gibt es in dem Monat schon eine Vorgabe.</p>}
        <button className="btn primary" disabled={!valid}>Speichern</button>
        {target && (
          <ConfirmButton
            label="Vorgabe löschen"
            confirm="Wirklich löschen? Buchungen bleiben."
            onConfirm={() => void act(() => api('DELETE', `/targets/${month}/${target.costCenterId}`), 'Vorgabe gelöscht').then((ok) => ok && onClose())}
          />
        )}
      </form>
    </Modal>
  );
}

const BLOCKS = [['8', 'Ganze Tage'], ['4', 'Halbe Tage'], ['2', 'Gemischt']] as const;
type Block = (typeof BLOCKS)[number][0];

/** Der Monat als Mo bis Fr. Vorhandenes blass, Vorgeschlagenes in Farbe. Ein Tipp nimmt einen Tag heraus. */
function Preview(props: { month: Day; proposal: EntryInput[]; free: Set<Day>; skipped: Set<Day>; onToggle: (d: Day) => void }) {
  const { entries, centers, holiday } = useStore();
  const colorOf = useCenterColor();
  const days = dayRange(props.month, spanEnd(props.month, 'month')).filter((d) => !isWeekend(d));
  const items = (list: EntryInput[], className: string) =>
    list.map((e, i) => {
      const c = centers.get(e.costCenterId);
      return (
        <span key={className + i} className={`plan-item ${className}`} {...colorOf(c)}>
          <span>{c?.name.split(' ')[0]}</span> <b>{formatNumber(e.hours)}</b>
        </span>
      );
    });
  return (
    <div className="plan">
      {WEEKDAYS.slice(0, 5).map((w) => <small key={w} aria-hidden="true">{w}</small>)}
      {days.map((d, i) => {
        const own = props.proposal.filter((e) => e.day === d);
        const free = props.free.has(d);
        const skipped = free && props.skipped.has(d);
        return (
          <button
            key={d}
            type="button"
            className={`plan-day ${skipped ? 'skipped' : ''}`}
            style={i === 0 ? { gridColumnStart: weekday(d) + 1 } : undefined}
            disabled={!free}
            aria-pressed={free ? !skipped : undefined}
            aria-label={[
              formatDay(d, { weekday: 'long', day: 'numeric', month: 'long' }), holiday(d), skipped && 'bleibt frei',
              ...own.map((e) => `${hoursText(e.hours)} ${centers.get(e.costCenterId)?.name}`),
            ].filter(Boolean).join(', ')}
            onClick={() => props.onToggle(d)}
          >
            <small>{Number(d.slice(8))}</small>
            {items(entries.filter((e) => e.day === d), 'old')}
            {items(own, 'new')}
            {skipped && <small>frei</small>}
            {!own.length && holiday(d) && !entries.some((e) => e.day === d) && <small>Feiertag</small>}
          </button>
        );
      })}
    </div>
  );
}

function DistributeDialog({ month, status, onClose }: { month: Day; status: TargetStatus[]; onClose: () => void }) {
  const { entries, data, centers, holiday, mutate } = useStore();
  const { targetHours, region } = data.settings;
  const [block, setBlock] = useState<Block>('8');
  const free = useMemo(() => freeDays(month, entries, targetHours, (d) => !!holiday(d)), [month, entries, targetHours, holiday]);
  const [skipped, setSkipped] = useState(() => new Set(free.map((f) => f.day).filter(isHalfHoliday)));
  const [withHolidays, setWithHolidays] = useState(true);

  const usable = free.filter((f) => !skipped.has(f.day));
  // „Ganze Tage“ richtet sich nach dem eigenen Tagessoll, das auch 7 oder 7,5 h sein kann.
  const size = block === '8' ? targetHours : block === '4' ? targetHours / 2 : 2;
  const proposal = distribute(status, usable, size);

  const center = holidayCenter(data.costCenters);
  const booked = new Set(entries.map((e) => e.day));
  const openHolidays = center ? dayRange(month, spanEnd(month, 'month')).filter((d) => !isWeekend(d) && holiday(d) && !booked.has(d)) : [];
  const holidayEntries = withHolidays
    ? openHolidays.map((day): EntryInput => ({ day, hours: targetHours, costCenterId: center!.id, location: NO_LOCATION, nonChargeable: false, comment: '' }))
    : [];
  const create = [...proposal, ...holidayEntries];

  const placed = (t: Target) => sumHours(proposal.filter((e) => e.costCenterId === t.costCenterId));
  const left = round(sumHours(usable) - sumHours(proposal));

  return (
    <Modal title={`${spanLabel(month, 'month')} verteilen`} onClose={onClose}>
      <div className="form">
        <Segmented label="Aufteilung" value={block} options={BLOCKS} onChange={setBlock} />
        <Preview
          month={month}
          proposal={create}
          free={new Set(free.map((f) => f.day))}
          skipped={skipped}
          onToggle={(d) =>
            setSkipped((s) => {
              const next = new Set(s);
              if (!next.delete(d)) next.add(d);
              return next;
            })
          }
        />
        <p className="note">Vorhandene Buchungen sind blass und bleiben unverändert. Tippe auf einen Tag, um ihn frei zu lassen.</p>
        <ul className="plan-sum">
          {status.filter((s) => s.rest > 0).map((s) => {
            const missing = round(s.rest - placed(s.target));
            return (
              <li key={s.target.costCenterId}>
                <CenterDot center={centers.get(s.target.costCenterId)} />
                <span>{centers.get(s.target.costCenterId)?.name}</span>
                <b className={missing ? 'over' : ''}>{missing ? `${hoursText(missing)} passen nicht` : hoursText(s.rest)}</b>
              </li>
            );
          })}
        </ul>
        {openHolidays.length > 0 && (
          <Toggle label="Feiertage mitbuchen" hint={openHolidays.map((d) => `${formatDay(d, { day: 'numeric', month: 'numeric' })} ${holiday(d)}`).join(', ')} on={withHolidays} onChange={setWithHolidays} />
        )}
        <p className="note" role="status">
          {left > 0 && `Danach sind noch ${hoursText(left)} frei. `}
          {!region && (
            <>
              Bisher zählen nur bundesweite Feiertage. Dein Bundesland wählst du unter <a href="#/einstellungen">Einstellungen</a>.
            </>
          )}
        </p>
        <button
          type="button"
          className="btn primary"
          disabled={!create.length}
          onClick={() => {
            void mutate({ create }, `${hoursText(sumHours(create))} verteilt`);
            onClose();
          }}
        >
          {create.length ? `${hoursText(sumHours(create))} buchen` : 'Kein freier Tag übrig'}
        </button>
      </div>
    </Modal>
  );
}

function TargetRow({ status: s, onEdit }: { status: TargetStatus; onEdit: () => void }) {
  const { centers } = useStore();
  const { hours } = s.target;
  const done = round(s.booked + s.planned);
  const over = round(done - hours);
  const width = (h: number) => `${(h / Math.max(hours, done)) * 100}%`;
  const c = centers.get(s.target.costCenterId);
  return (
    <button type="button" className="budget" onClick={onEdit}>
      <span className="budget-head">
        <span>
          <CenterDot center={c} /> {c?.name}
        </span>
        <b className={over > 0 ? 'over' : ''}>{over > 0 ? `${formatPt(over)} zu viel` : s.rest ? `${formatPt(s.rest)} offen` : 'Erfüllt'}</b>
      </span>
      <span className={`meter ${over > 0 ? 'over' : ''}`}>
        <i style={{ width: width(s.booked) }} />
        {s.planned > 0 && <i className="planned" style={{ width: width(s.planned) }} />}
      </span>
      <small>
        {formatNumber(s.booked / HOURS_PER_DAY)} von {formatPt(hours)} gebucht{s.planned > 0 && `, ${formatPt(s.planned)} vorgemerkt`}
      </small>
    </button>
  );
}

export function TargetsPage() {
  const { data, entries, centers, today, holiday, act, toast } = useStore();
  const [day, setDay] = useState(today);
  const [dialog, setDialog] = useState<'new' | 'distribute' | Target | null>(null);
  const month = spanStart(day, 'month');
  const targets = data.targets.filter((t) => t.month === month);
  const status = targetStatus(targets, entries, today);
  const rest = round(status.reduce((n, s) => n + s.rest, 0));
  const free = sumHours(freeDays(month, entries, data.settings.targetHours, (d) => !!holiday(d)));
  const holidays = dayRange(month, spanEnd(month, 'month')).filter((d) => holiday(d) && !isWeekend(d));
  const bookedOther = sumHours(inRange(entries, month, spanEnd(month, 'month')).filter((e) => !targets.some((t) => t.costCenterId === e.costCenterId)));

  const previous = shiftSpan(month, 'month', -1);
  const copy = () => {
    const list = data.targets.filter((t) => t.month === previous && centers.get(t.costCenterId)?.active && !targets.some((x) => x.costCenterId === t.costCenterId));
    if (!list.length) return toast(`Aus ${spanLabel(previous, 'month')} kommen keine weiteren Vorgaben dazu.`);
    void act(() => api('POST', '/targets', { targets: list.map((t) => ({ ...t, month })) }), 'Vorgaben übernommen');
  };

  return (
    <div className="narrow">
      <header className="page-head wide-head">
        <h1>Vorgaben</h1>
        <SpanPager span="month" day={day} onChange={setDay} />
      </header>
      <section className="card">
        {status.length ? (
          status.map((s) => <TargetRow key={s.target.costCenterId} status={s} onEdit={() => setDialog(s.target)} />)
        ) : (
          <p className="note">Trage ein, wie viel in diesem Monat auf welche Kostenstelle soll. Danach verteilt die App die Stunden auf deine freien Tage.</p>
        )}
      </section>
      {status.length > 0 && (
        <section className="card form">
          <p>
            <b>{formatPt(rest)}</b> aus den Vorgaben sind offen, <b>{formatPt(free)}</b> sind im Monat noch frei.
            {rest > free && <span className="error"> Das sind {formatPt(rest - free)} zu viel.</span>}
          </p>
          <button type="button" className="btn primary" disabled={!rest || !free} onClick={() => setDialog('distribute')}>
            <Wand2 size={20} /> {rest ? (free ? 'Verteilen' : 'Kein freier Tag übrig') : 'Alles verteilt'}
          </button>
        </section>
      )}
      <div className="actions">
        <button type="button" className={`btn ${status.length ? '' : 'primary'}`} onClick={() => setDialog('new')}>
          <Plus size={20} /> Vorgabe
        </button>
        <button type="button" className="btn" onClick={copy}>
          <Copy size={20} /> Vom Vormonat
        </button>
      </div>
      <p className="note">
        {holidays.length > 0 && `Feiertage: ${holidays.map((d) => `${formatDay(d, { weekday: 'short', day: 'numeric', month: 'numeric' })} ${holiday(d)}`).join(', ')}. `}
        {status.length > 0 && bookedOther > 0 && `${formatPt(bookedOther)} liegen auf Kostenstellen ohne Vorgabe.`}
      </p>
      {dialog === 'distribute' && <DistributeDialog month={month} status={status} onClose={() => setDialog(null)} />}
      {dialog && dialog !== 'distribute' && (
        <TargetDialog month={month} target={dialog === 'new' ? null : dialog} taken={targets.map((t) => t.costCenterId)} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
