import { useState } from 'react';
import { api } from '../api.ts';
import { Labeled } from '../components/ui.tsx';

export function LoginPage({ configured, onDone }: { configured: boolean; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('POST', configured ? '/login' : '/setup', { password });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="gate">
      <img src="/icon.svg" alt="" width="56" height="56" />
      <h1>Time-Tracker</h1>
      <p>{configured ? 'Melde dich an. Das Gerät bleibt danach angemeldet.' : 'Lege ein Passwort fest. Deine Buchungen bleiben auf deinem Server.'}</p>
      <form onSubmit={submit}>
        <Labeled label="Passwort" hint={configured ? undefined : 'Mindestens 8 Zeichen'}>
          {(id) => (
            <input
              id={id}
              type="password"
              autoFocus
              required
              minLength={configured ? undefined : 8}
              autoComplete={configured ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Labeled>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {configured ? 'Anmelden' : 'Passwort festlegen'}
        </button>
      </form>
    </main>
  );
}
