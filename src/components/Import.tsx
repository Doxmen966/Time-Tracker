import { FileArchive } from 'lucide-react';
import { useState } from 'react';
import { formatDay } from '../../shared/dates.ts';
import { VAULT_FILE, readVault, type VaultResult } from '../../shared/obsidian.ts';
import type { ImportResult } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useStore } from '../store.tsx';

const count = (n: number, one: string, many: string) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

/** Der Vault wird im Browser entpackt. An den Server gehen nur Buchungen und Kostenstellen. */
async function readZip(file: File): Promise<VaultResult> {
  const { unzipSync, strFromU8 } = await import('fflate');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: (f) => VAULT_FILE.test(f.name.normalize('NFC')) });
  } catch {
    throw new Error('Das ist keine lesbare ZIP-Datei.');
  }
  const vault = readVault(Object.entries(files).map(([path, bytes]) => ({ path, text: strFromU8(bytes) })));
  if (!vault.entries.length) throw new Error('In der Datei sind keine Buchungen. Gesucht wird der Ordner 30_Zeiterfassung.');
  return vault;
}

export function ImportCard() {
  const { act } = useStore();
  const [vault, setVault] = useState<VaultResult | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (file: File) => {
    setBusy(true);
    setError('');
    setPreview(null);
    try {
      const v = await readZip(file);
      setVault(v);
      setPreview(await api<ImportResult>('POST', '/import', { costCenters: v.costCenters, entries: v.entries, dryRun: true }));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const run = async () => {
    setBusy(true);
    const ok = await act(
      () => api('POST', '/import', { costCenters: vault!.costCenters, entries: vault!.entries }),
      `${count(preview!.entries, 'Buchung', 'Buchungen')} übernommen`,
    );
    if (ok) setPreview(null);
    setBusy(false);
  };
  const day = (d: string) => formatDay(d, { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className="card">
      <h2>Aus Obsidian übernehmen</h2>
      <p className="note">
        Lade deinen Vault bei GitHub als ZIP herunter (Code, Download ZIP) und wähle die Datei hier aus. Übernommen werden Buchungen und Kostenstellen. Was schon da
        ist, bleibt unverändert, du kannst den Import also wiederholen.
      </p>
      <label className={`btn file ${busy ? 'busy' : ''}`}>
        <FileArchive size={20} /> ZIP-Datei wählen
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = '';
          }}
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {vault && preview && (
        <div className="preview">
          <p>
            <b>{count(preview.entries, 'neue Buchung', 'neue Buchungen')}</b> und <b>{count(preview.costCenters, 'neue Kostenstelle', 'neue Kostenstellen')}</b>.
            {preview.skipped > 0 && ` ${count(preview.skipped, 'Buchung ist', 'Buchungen sind')} schon da.`} Die Datei reicht vom {day(vault.entries[0].day)} bis {day(vault.entries.at(-1)!.day)}.
          </p>
          {vault.problems.length > 0 && (
            <details>
              <summary>{count(vault.problems.length, 'Hinweis', 'Hinweise')}</summary>
              <ul>{vault.problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          {preview.entries + preview.costCenters > 0 && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => void run()}>
              Jetzt übernehmen
            </button>
          )}
        </div>
      )}
    </section>
  );
}
