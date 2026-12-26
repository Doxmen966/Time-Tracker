import { BellRing, CalendarDays, ChevronLeft, ChevronRight, Plus, Repeat2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addDays, dayRange, formatDay, isWeekend, spanStart, WEEKDAYS, weekday, type Day } from '../../shared/dates.ts';
import { formatNumber, openDays, repeatSuggestion, round, sumHours } from '../../shared/logic.ts';
import { holidayCenter } from '../../shared/distribute.ts';
import { CATEGORIES, NO_LOCATION } from '../../shared/types.ts';
import { CenterDot, useCenterColor } from '../components/color.tsx';
import { EntryForm, hoursText, useLastLocation } from '../components/EntryForm.tsx';
import { EntryList } from '../components/Entries.tsx';
import { ImportCard } from '../components/Import.tsx';
import { currentSubscription, enablePush, pushSupport } from '../push.ts';
import { go } from '../router.ts';
import { useStore } from '../store.tsx';

const open = (day: Day, today: Day) => go(day === today ? 'tag' : `tag/${day}`, true);

function WeekStrip({ day }: { day: Day }) {
  const { entries, centers, data, today } = useStore();
  const colorOf = useCenterColor();
  const start = spanStart(day, 'week');
  const target = data.settings.targetHours;
  return (
    <div className="week">
      <button type="button" className="icon-btn" onClick={() => open(addDays(day, -7), today)} aria-label="Woche zurück">
        <ChevronLeft size={22} />
      </button>
      {dayRange(start, addDays(start, 6)).map((d) => {
        const list = entries.filter((e) => e.day === d);
        const total = sumHours(list);
        const missing = !isWeekend(d) && d <= today && total < target;
        return (
          <button
            key={d}
            type="button"
            className={`week-day ${missing ? 'missing' : ''} ${d === today ? 'today' : ''}`}
            aria-current={d === day ? 'date' : undefined}
            aria-label={`${formatDay(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${hoursText(total)}`}
            onClick={() => open(d, today)}
          >
            <small>{WEEKDAYS[weekday(d)]}</small>
            <b>{Number(d.slice(8))}</b>
            <span className="fill">
              {CATEGORIES.flatMap((cat) => list.filter((e) => centers.get(e.costCenterId)?.category === cat)).map((e) => {
                const color = colorOf(centers.get(e.costCenterId));
                return <i key={e.id} {...color} style={{ ...color.style, height: `${(e.hours / Math.max(target, total)) * 100}%` }} />;
              })}
            </span>
            <small>{total ? formatNumber(total) : missing ? 'offen' : '–'}</small>
          </button>
        );
      })}
      <button type="button" className="icon-btn" onClick={() => open(addDays(day, 7), today)} aria-label="Woche vor">
        <ChevronRight size={22} />
      </button>
    </div>
  );
}

function RepeatCard({ day }: { day: Day }) {
  const { entries, data, centers, mutate } = useStore();
  const s = repeatSuggestion(entries, data.costCenters, day);
  if (!s) return null;
  return (
    <section className="card repeat">
      <div>
        <h2>Wie {formatDay(s.from, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        {s.entries.map((e, i) => (
          <p key={i}>
            <CenterDot center={centers.get(e.costCenterId)} /> <b>{hoursText(e.hours)}</b> {centers.get(e.costCenterId)?.name}
            {e.location !== NO_LOCATION && `, ${e.location}`}
          </p>
        ))}
      </div>
      <button type="button" className="btn primary" onClick={() => void mutate({ create: s.entries }, `${hoursText(sumHours(s.entries))} gebucht`)}>
        <Repeat2 size={20} /> Übernehmen
      </button>
    </section>
  );
}

/** An Feiertagen statt der Vorlage vom letzten Arbeitstag */
function HolidayCard({ day, name }: { day: Day; name: string }) {
  const { data, mutate } = useStore();
  const center = holidayCenter(data.costCenters);
  const hours = data.settings.targetHours;
  return (
    <section className="card repeat">
      <div>
        <h2>{name}</h2>
        <p>
          {center ? (
            <>
              <CenterDot center={center} /> <b>{hoursText(hours)}</b> {center.name}
            </>
          ) : (
            'Lege eine Kostenstelle „Feiertag“ als Abwesenheit an, dann buchst du diesen Tag mit einem Tipp.'
          )}
        </p>
      </div>
      {center && (
        <button
          type="button"
          className="btn primary"
          onClick={() => void mutate({ create: [{ day, hours, costCenterId: center.id, location: NO_LOCATION, nonChargeable: false, comment: '' }] }, `${hoursText(hours)} gebucht`)}
        >
          Feiertag buchen
        </button>
      )}
    </section>
  );
}

function OpenDays({ day }: { day: Day }) {
  const { entries, data, today } = useStore();
  const [all, setAll] = useState(false);
  const list = openDays(entries, today, data.settings.targetHours);
  if (!list.length) return <p className="note">Bis heute ist alles gebucht.</p>;
  const shown = all ? list : list.slice(0, 6);
  return (
    <section className="card">
      <h2>{list.length === 1 ? 'Ein offener Tag' : `${list.length} offene Tage`}</h2>
      {shown.map((o) => (
        <button key={o.day} type="button" className="list-row" aria-current={o.day === day ? 'true' : undefined} onClick={() => open(o.day, today)}>
          <span>{o.day === today ? 'Heute' : formatDay(o.day, { weekday: 'short', day: 'numeric', month: 'long' })}</span>
          <small>{hoursText(o.missing)} fehlen</small>
        </button>
      ))}
      {list.length > shown.length && (
        <button type="button" className="add-row" onClick={() => setAll(true)}>
          Alle zeigen
        </button>
      )}
    </section>
  );
}

const HINT = 'zeiten-push-hint';

/** Angebot, die Erinnerung auf diesem Gerät einzuschalten. Verschwindet nach einer Antwort für immer. */
function PushHint() {
  const { data, toast } = useStore();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (pushSupport() === 'ok' && !localStorage.getItem(HINT)) void currentSubscription().then((s) => setShow(!s));
  }, []);
  if (!show || !data.settings.reminderEnabled) return null;
  const close = () => {
    localStorage.setItem(HINT, '1');
    setShow(false);
  };
  return (
    <section className="card">
      <h2>Um {data.settings.reminderTime} Uhr erinnern?</h2>
      <p className="note">Dieses Gerät bekommt eine Nachricht, wenn für den Tag noch Stunden fehlen. Von dort kannst du den letzten Arbeitstag direkt übernehmen.</p>
      <div className="actions">
        <button
          type="button"
          className="btn"
          onClick={() =>
            void enablePush(data.vapidPublicKey).then(
              () => {
                close();
                toast('Erinnerung ist eingeschaltet');
              },
              (e: Error) => toast(e.message),
            )
          }
        >
          <BellRing size={18} /> Einschalten
        </button>
        <button type="button" className="btn ghost" onClick={close}>
          Nein
        </button>
      </div>
    </section>
  );
}

export function DayPage({ day }: { day: Day }) {
  const { entries, data, today, holiday, mutate } = useStore();
  const holidayToday = holiday(day);
  const list = entries.filter((e) => e.day === day);
  const total = sumHours(list);
  const target = isWeekend(day) ? 0 : data.settings.targetHours;
  const [adding, setAdding] = useState<Day | null>(null);
  const location = useLastLocation(day);
  const showForm = total < target || adding === day;

  return (
    <div className="columns">
      <div>
        <header className="day-head">
          <div>
            <h1>{day === today ? 'Heute' : formatDay(day, { weekday: 'long' })}</h1>
            <p>{formatDay(day, { weekday: day === today ? 'long' : undefined, day: 'numeric', month: 'long', year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}{list.length > 0 && holidayToday && ` · ${holidayToday}`}</p>
          </div>
          <label className="icon-btn date-jump" title="Zu einem Datum springen">
            <CalendarDays size={22} />
            <input
              type="date"
              aria-label="Zu einem Datum springen"
              value={day}
              onClick={(e) => e.currentTarget.showPicker?.()}
              onChange={(e) => e.target.value && open(e.target.value, today)}
            />
          </label>
        </header>
        <WeekStrip day={day} />

        {!list.length && target > 0 && (holidayToday ? <HolidayCard day={day} name={holidayToday} /> : <RepeatCard day={day} />)}
        {list.length > 0 && (
          <section className="card">
            <div className="card-row">
              <h2>Gebucht</h2>
              <span className={`total ${target && total !== target ? 'off' : ''}`}>
                <b>{formatNumber(total)}</b> {target ? `von ${formatNumber(target)} h` : 'h'}
              </span>
            </div>
            <EntryList entries={list} />
          </section>
        )}
        {showForm ? (
          <section className="card">
            <h2>{list.length ? 'Weitere Buchung' : 'Neue Buchung'}</h2>
            <EntryForm
              key={`${day}-${list.length}`}
              initial={{ day, hours: total < target ? round(target - total) : 8, location, nonChargeable: false, comment: '' }}
              submit={(e) => `${hoursText(e.hours)} buchen`}
              onSubmit={(e) => {
                setAdding(null);
                void mutate({ create: [e] }, `${hoursText(e.hours)} gebucht`);
              }}
            />
          </section>
        ) : (
          <button type="button" className="btn wide" onClick={() => setAdding(day)}>
            <Plus size={20} /> {list.length ? 'Weitere Buchung' : 'Buchung eintragen'}
          </button>
        )}
      </div>
      <aside>
        {entries.length ? <OpenDays day={day} /> : <ImportCard />}
        {entries.length > 0 && <PushHint />}
      </aside>
    </div>
  );
}
