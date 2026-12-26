import { Building2, ChevronRight, Download, LogOut, Palette, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { WEEKDAYS } from '../../shared/dates.ts';
import { REGIONS, isRegion } from '../../shared/holidays.ts';
import type { Settings } from '../../shared/types.ts';
import { api } from '../api.ts';
import { ImportCard } from '../components/Import.tsx';
import { Chip, Labeled, NumberInput, PageHead, Toggle } from '../components/ui.tsx';
import { currentSubscription, disablePush, enablePush, pushSupport } from '../push.ts';
import { useStore } from '../store.tsx';

function Reminder() {
  const { data, act, toast, reload } = useStore();
  const { settings } = data;
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ntfy, setNtfy] = useState(settings.ntfyUrl);
  const [time, setTime] = useState(settings.reminderTime);
  const support = pushSupport();
  useEffect(() => void currentSubscription().then((s) => setSubscribed(!!s)), []);

  const save = (patch: Partial<Settings>, done?: string) => act(() => api('PATCH', '/settings', patch), done);
  const togglePush = async (on: boolean) => {
    setBusy(true);
    setError('');
    try {
      if (on) await enablePush(data.vapidPublicKey);
      else await disablePush();
      setSubscribed(on);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const test = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ sent: number; errors: string[] }>('POST', '/push/test', {});
      if (r.errors.length) setError(`Nicht alles kam durch: ${r.errors.join(', ')}`);
      if (r.sent) toast(r.sent === 1 ? 'Testnachricht ist unterwegs' : `Testnachricht an ${r.sent} Empfänger ist unterwegs`);
      else if (!r.errors.length) setError('Es ist noch kein Gerät angemeldet. Schalte zuerst „Nachricht auf diesem Gerät“ ein.');
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <section className="card form">
      <h2>Erinnerung</h2>
      <Toggle label="Ans Eintragen erinnern" hint="Nur, wenn für den Tag noch Stunden fehlen" on={settings.reminderEnabled} onChange={(reminderEnabled) => void save({ reminderEnabled })} />
      <Labeled label="Uhrzeit" hint={`Auf dem Server ist es ${data.serverTime} Uhr (${data.timeZone})`}>
        {(id) => (
          <input
            id={id}
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            onBlur={() => (time ? time !== settings.reminderTime && void save({ reminderTime: time }, `Erinnerung um ${time} Uhr`) : setTime(settings.reminderTime))}
          />
        )}
      </Labeled>
      <fieldset>
        <legend>An diesen Tagen</legend>
        <div className="chips weekdays">
          {WEEKDAYS.map((w, i) => {
            const on = settings.reminderDays.includes(i);
            return (
              <Chip key={w} on={on} onClick={() => void save({ reminderDays: on ? settings.reminderDays.filter((d) => d !== i) : [...settings.reminderDays, i] })}>
                {w}
              </Chip>
            );
          })}
        </div>
      </fieldset>
      {support === 'ok' ? (
        <Toggle label="Nachricht auf diesem Gerät" hint="In jedem Browser und auf jedem Gerät einmal einschalten" on={subscribed} onChange={(on) => !busy && void togglePush(on)} />
      ) : (
        <p className="note">
          {support === 'insecure'
            ? 'Benachrichtigungen brauchen eine sichere Verbindung. Öffne die App über deine HTTPS-Adresse von Tailscale.'
            : 'Dieser Browser kann hier keine Benachrichtigungen empfangen. Auf dem iPhone musst du die App zuerst zum Home-Bildschirm hinzufügen.'}
        </p>
      )}
      <Labeled label="ntfy-Thema (optional)" hint="Schickt die Erinnerung zusätzlich an die App ntfy, ohne Namen von Kostenstellen.">
        {(id) => (
          <input
            id={id}
            type="url"
            inputMode="url"
            placeholder="https://ntfy.sh/mein-thema"
            value={ntfy}
            onChange={(e) => setNtfy(e.target.value)}
            onBlur={() => ntfy !== settings.ntfyUrl && void save({ ntfyUrl: ntfy }, 'Gespeichert')}
          />
        )}
      </Labeled>
      <button type="button" className="btn" disabled={busy} onClick={() => void test()}>
        Testnachricht senden
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="note">
        {data.devices === 0 ? 'Noch kein Gerät angemeldet.' : data.devices === 1 ? '1 Gerät angemeldet.' : `${data.devices} Geräte angemeldet.`}{' '}
        {data.reminderLog &&
          `Letzte Erinnerung: ${new Date(data.reminderLog.at).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, ${
            data.reminderLog.sent ? 'verschickt' : `fehlgeschlagen (${data.reminderLog.errors.join(', ')})`
          }.`}
      </p>
    </section>
  );
}

function Workday() {
  const { data, act } = useStore();
  const { settings } = data;
  const [target, setTarget] = useState<number | null | undefined>(settings.targetHours);
  const [name, setName] = useState('');
  const save = (patch: Partial<Settings>, done?: string) => act(() => api('PATCH', '/settings', patch), done);
  return (
    <section className="card form">
      <h2>Arbeitstag</h2>
      <Labeled label="Soll in Stunden" hint="Gilt Montag bis Freitag. 1 PT sind immer 8 h.">
        {(id) => (
          <span onBlur={() => (target && target <= 24 ? target !== settings.targetHours && void save({ targetHours: target }, 'Soll gespeichert') : setTarget(settings.targetHours))}>
            <NumberInput id={id} value={target} onChange={setTarget} />
          </span>
        )}
      </Labeled>
      <Labeled label="Feiertage" hint="An Feiertagen kommt keine Erinnerung, und das Verteilen lässt sie frei.">
        {(id) => (
          <select id={id} value={settings.region} onChange={(e) => void save({ region: isRegion(e.target.value) ? e.target.value : '' }, 'Feiertage gespeichert')}>
            <option value="">Nur bundesweite</option>
            {Object.entries(REGIONS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        )}
      </Labeled>
      <fieldset>
        <legend>Orte zur Auswahl</legend>
        <div className="chips">
          {settings.locations.map((l) => (
            <button key={l} type="button" className="chip" aria-label={`${l} entfernen`} onClick={() => void save({ locations: settings.locations.filter((x) => x !== l) }, `${l} entfernt, Buchungen bleiben unverändert`)}>
              {l} <X size={16} />
            </button>
          ))}
        </div>
      </fieldset>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && (await save({ locations: [...settings.locations, name.trim()] }))) setName('');
        }}
      >
        <input type="text" aria-label="Neuer Ort" placeholder="Neuer Ort" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()}>
          <Plus size={18} /> Hinzufügen
        </button>
      </form>
    </section>
  );
}

function Password() {
  const { data, act } = useStore();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  if (data.passwordFromEnv) return <p className="note">Das Passwort legst du in Unraid über die Variable APP_PASSWORD fest.</p>;
  return (
    <details>
      <summary>Passwort ändern</summary>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => api('POST', '/password', { current, password }), 'Passwort geändert')) {
            setCurrent('');
            setPassword('');
          }
        }}
      >
        <Labeled label="Bisheriges Passwort">
          {(id) => <input id={id} type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Labeled>
        <Labeled label="Neues Passwort" hint="Andere Geräte werden abgemeldet">
          {(id) => <input id={id} type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Labeled>
        <button className="btn">Passwort ändern</button>
      </form>
    </details>
  );
}

export function SettingsPage() {
  const { data, entries, today } = useStore();
  const logout = async () => {
    await disablePush().catch(() => {});
    await api('POST', '/logout', {});
    location.reload();
  };
  const from = entries[0]?.day ?? today;
  const to = entries.at(-1)?.day ?? today;
  return (
    <>
      <PageHead title="Einstellungen" />
      <div className="columns even">
        <div>
          <a className="card link-card" href="#/kostenstellen">
            <Building2 size={22} />
            <span>
              Kostenstellen
              <small>{data.costCenters.filter((c) => c.active).length} aktiv, mit Kategorie, Kunde und Budget</small>
            </span>
            <ChevronRight size={20} />
          </a>
          <a className="card link-card" href="#/kunden">
            <Palette size={22} />
            <span>
              Kundenfarben
              <small>Eine eigene Farbe für jeden Kunden</small>
            </span>
            <ChevronRight size={20} />
          </a>
          <Reminder />
        </div>
        <div>
          <Workday />
          <ImportCard />
          <section className="card form">
            <h2>Daten und Zugang</h2>
            <a className="btn" href={`/api/export.xlsx?from=${from}&to=${to}`} download>
              <Download size={18} /> Alle Buchungen als Excel
            </a>
            <Password />
            <button type="button" className="btn ghost" onClick={() => void logout()}>
              <LogOut size={18} /> Abmelden
            </button>
          </section>
        </div>
      </div>
    </>
  );
}
