import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { localDay, type Day } from '../shared/dates.ts';
import { holidayName } from '../shared/holidays.ts';
import { byId } from '../shared/logic.ts';
import type { AppData, Batch, CostCenter, Entry } from '../shared/types.ts';
import { api } from './api.ts';

interface Store {
  data: AppData;
  entries: Entry[];
  centers: Map<number, CostCenter>;
  today: Day;
  /** Name des Feiertags im eingestellten Bundesland */
  holiday: (day: Day) => string | undefined;
  /** Ändert Buchungen sofort in der Anzeige und danach auf dem Server. Mit `done` erscheint ein Hinweis mit „Rückgängig“. */
  mutate: (batch: Batch, done?: string) => Promise<boolean>;
  reload: () => Promise<void>;
  /** Führt eine Änderung aus und lädt neu. Fehler landen als Hinweis am unteren Rand. */
  act: (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;
  toast: (text: string) => void;
}

const Ctx = createContext<Store>(null!);
export const useStore = () => useContext(Ctx);

const sorted = (list: Entry[]) => list.sort((a, b) => a.day.localeCompare(b.day) || Math.abs(a.id) - Math.abs(b.id));

function apply(entries: Entry[], { created, update = [], remove = [] }: { created: Entry[]; update?: Entry[]; remove?: number[] }): Entry[] {
  const gone = new Set(remove);
  const changed = new Map(update.map((e) => [e.id, e]));
  return sorted([...entries.filter((e) => !gone.has(e.id)).map((e) => changed.get(e.id) ?? e), ...created]);
}

export function StoreProvider({ initial, children }: { initial: AppData; children: ReactNode }) {
  const [data, setData] = useState(initial);
  const [today, setToday] = useState(() => localDay(new Date()));
  const [message, setMessage] = useState<{ text: string; id: number; undo?: Batch } | null>(null);

  const entries = useRef(initial.entries);
  // Neue Buchungen haben bis zur Antwort des Servers eine negative Id.
  const nextTemp = useRef(-1);
  const realIds = useRef(new Map<number, number>());
  // Änderungen gehen nacheinander raus, damit sich schnelle Eingaben nicht überholen.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const enqueue = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const p = queue.current.then(job, job);
    queue.current = p.catch(() => {});
    return p;
  }, []);

  const setEntries = useCallback((next: Entry[]) => {
    entries.current = next;
    setData((d) => ({ ...d, entries: next }));
  }, []);
  const toast = useCallback((text: string, undo?: Batch) => setMessage({ text, id: Date.now(), undo }), []);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.undo ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [message]);

  const fetchAll = useCallback(async () => {
    const d = await api<AppData>('GET', '/data');
    entries.current = d.entries;
    setData(d);
  }, []);
  const reload = useCallback(() => enqueue(fetchAll), [enqueue, fetchAll]);

  const mutate = useCallback(
    async (batch: Batch, done?: string) => {
      const real = (id: number) => realIds.current.get(id) ?? id;
      const update = (batch.update ?? []).map((e) => ({ ...e, id: real(e.id) }));
      const remove = (batch.remove ?? []).map(real);
      const created = (batch.create ?? []).map((e): Entry => ({ ...e, id: nextTemp.current-- }));
      const touched = new Set(update.map((e) => e.id));
      const inverse: Batch = {
        create: entries.current.filter((e) => remove.includes(e.id)).map(({ id: _, ...e }) => e),
        update: entries.current.filter((e) => touched.has(e.id)),
        remove: created.map((e) => e.id),
      };
      setEntries(apply(entries.current, { created, update, remove }));
      return enqueue(async () => {
        try {
          const res = await api<{ created: number[] }>('POST', '/entries', {
            create: created.map(({ id: _, ...e }) => e),
            update: update.map((e) => ({ ...e, id: real(e.id) })),
            remove: remove.map(real),
          });
          created.forEach((e, i) => realIds.current.set(e.id, res.created[i]));
          if (created.length) setEntries(sorted(entries.current.map((e) => (e.id < 0 ? { ...e, id: real(e.id) } : e))));
          if (done) toast(done, inverse);
          return true;
        } catch (e) {
          toast(`Nicht gespeichert: ${(e as Error).message}`);
          await fetchAll().catch(() => {
            const back = (inverse.create ?? []).map((x): Entry => ({ ...x, id: nextTemp.current-- }));
            setEntries(apply(entries.current, { created: back, update: inverse.update, remove: inverse.remove }));
          });
          return false;
        }
      });
    },
    [enqueue, fetchAll, setEntries, toast],
  );

  const act = useCallback(
    async (fn: () => Promise<unknown>, done?: string) => {
      try {
        await fn();
        await reload();
        if (done) toast(done);
        return true;
      } catch (e) {
        toast((e as Error).message);
        return false;
      }
    },
    [reload, toast],
  );

  useEffect(() => {
    const refresh = () => {
      setToday(localDay(new Date()));
      if (document.visibilityState === 'visible') void reload().catch(() => {});
    };
    const clock = setInterval(() => setToday(localDay(new Date())), 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('entries-changed', refresh);
    return () => {
      clearInterval(clock);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('entries-changed', refresh);
    };
  }, [reload]);

  const store = useMemo<Store>(
    () => ({ data, entries: data.entries, centers: byId(data.costCenters), today, holiday: (d) => holidayName(d, data.settings.region), mutate, reload, act, toast }),
    [data, today, mutate, reload, act, toast],
  );

  const undo = message?.undo;
  return (
    <Ctx.Provider value={store}>
      {children}
      <div className="toast-slot" role="status">
        {message && (
          <div className="toast" key={message.id}>
            {message.text}
            {undo && (
              <button
                type="button"
                onClick={() => {
                  setMessage(null);
                  void mutate(undo);
                }}
              >
                Rückgängig
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
