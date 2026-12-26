import { CalendarCheck, ChartNoAxesColumn, Settings2, Table2, Target, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { isDay } from '../shared/dates.ts';
import type { AppData } from '../shared/types.ts';
import { ApiError, api, setLoggedOutHandler } from './api.ts';
import { CostCenterPage, CostCentersPage } from './pages/CostCenters.tsx';
import { CustomersPage } from './pages/Customers.tsx';
import { DayPage } from './pages/Day.tsx';
import { LoginPage } from './pages/Login.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { StatsPage } from './pages/Stats.tsx';
import { TablePage } from './pages/Table.tsx';
import { TargetsPage } from './pages/Targets.tsx';
import { useRoute } from './router.ts';
import { StoreProvider, useStore } from './store.tsx';

type Phase = { name: 'loading' } | { name: 'error'; text: string } | { name: 'login'; configured: boolean } | { name: 'ready'; data: AppData };

export function App() {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });

  const load = useCallback(async () => {
    try {
      const s = await api<{ configured: boolean; loggedIn: boolean }>('GET', '/status');
      if (!s.loggedIn) return setPhase({ name: 'login', configured: s.configured });
      setPhase({ name: 'ready', data: await api<AppData>('GET', '/data') });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      setPhase({ name: 'error', text: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    setLoggedOutHandler(() => setPhase({ name: 'login', configured: true }));
    void load();
  }, [load]);

  if (phase.name === 'loading') return null;
  if (phase.name === 'error') {
    return (
      <main className="gate">
        <h1>Gerade nicht erreichbar</h1>
        <p>{phase.text} Prüfe, ob das Gerät mit Tailscale verbunden ist und der Container läuft.</p>
        <button type="button" className="btn primary" onClick={() => void load()}>
          Erneut versuchen
        </button>
      </main>
    );
  }
  if (phase.name === 'login') return <LoginPage configured={phase.configured} onDone={load} />;
  return (
    <StoreProvider initial={phase.data}>
      <Shell />
    </StoreProvider>
  );
}

const TABS: [string, string, LucideIcon][] = [
  ['tag', 'Tag', CalendarCheck],
  ['tabelle', 'Tabelle', Table2],
  ['vorgaben', 'Vorgaben', Target],
  ['auswertung', 'Auswertung', ChartNoAxesColumn],
  ['einstellungen', 'Einstellungen', Settings2],
];

function Shell() {
  const [tab = 'tag', arg] = useRoute();
  const { today } = useStore();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  let page = <DayPage day={isDay(arg) ? arg : today} />;
  if (tab === 'tabelle') page = <TablePage />;
  else if (tab === 'vorgaben') page = <TargetsPage />;
  else if (tab === 'auswertung') page = <StatsPage />;
  else if (tab === 'einstellungen') page = <SettingsPage />;
  else if (tab === 'kostenstellen') page = arg ? <CostCenterPage key={arg} id={arg} /> : <CostCentersPage />;
  else if (tab === 'kunden') page = <CustomersPage />;

  const active = tab === 'kostenstellen' || tab === 'kunden' ? 'einstellungen' : tab;
  return (
    <>
      <nav className="tabbar" aria-label="Hauptnavigation">
        {TABS.map(([id, label, Icon]) => (
          <a key={id} href={`#/${id}`} aria-current={active === id ? 'page' : undefined}>
            <Icon size={22} strokeWidth={active === id ? 2.3 : 1.8} />
            {label}
          </a>
        ))}
      </nav>
      <main className={`page ${tab}`}>{page}</main>
    </>
  );
}
