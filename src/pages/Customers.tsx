import { Check, ChevronRight, Pipette } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.ts';
import { PALETTE, colorStyle } from '../components/color.tsx';
import { Empty, Modal, PageHead } from '../components/ui.tsx';
import { useStore } from '../store.tsx';

function ColorDialog({ customer, onClose }: { customer: string; onClose: () => void }) {
  const { data, act } = useStore();
  const { customerColors } = data.settings;
  const [color, setColor] = useState<string | undefined>(customerColors[customer]);
  const own = color && !PALETTE.some(([, hex]) => hex === color) ? color : undefined;
  const usedBy = Object.keys(customerColors).filter((c) => c !== customer && customerColors[c] === color);

  const save = async () => {
    const { [customer]: _, ...rest } = customerColors;
    const next = color ? { ...rest, [customer]: color } : rest;
    if (await act(() => api('PATCH', '/settings', { customerColors: next }), 'Gespeichert')) onClose();
  };

  return (
    <Modal title={customer} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="swatches" role="group" aria-label="Farbe">
          {PALETTE.map(([name, hex]) => (
            <button key={hex} type="button" className="swatch" style={colorStyle(hex)} aria-label={name} title={name} aria-pressed={color === hex} onClick={() => setColor(hex)}>
              {color === hex && <Check size={22} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <div className="two">
          <label className={`btn own-color ${own ? 'on' : ''}`} style={own ? colorStyle(own) : undefined}>
            {own ? <i className="dot" /> : <Pipette size={18} />} Eigene Farbe
            <input type="color" aria-label="Eigene Farbe" value={color ?? '#2f6fe4'} onChange={(e) => setColor(e.target.value)} />
          </label>
          <button type="button" className={`btn own-color ${color ? '' : 'on'}`} aria-pressed={!color} onClick={() => setColor(undefined)}>
            Keine
          </button>
        </div>
        <p className="note" role="status">
          {!color
            ? 'Ohne eigene Farbe gilt die der Kategorie.'
            : usedBy.length
              ? `Diese Farbe hat auch ${usedBy.join(', ')}.`
              : 'Gilt für alle Kostenstellen dieses Kunden.'}
        </p>
        <button className="btn primary">Speichern</button>
      </form>
    </Modal>
  );
}

export function CustomersPage() {
  const { data } = useStore();
  const [editing, setEditing] = useState<string | null>(null);
  const customers = new Map<string, { count: number; active: boolean }>();
  for (const c of data.costCenters) {
    if (!c.customer) continue;
    const k = customers.get(c.customer);
    customers.set(c.customer, { count: (k?.count ?? 0) + 1, active: c.active || !!k?.active });
  }
  // Kunden ohne aktive Kostenstelle stehen hinten.
  const list = [...customers].sort(([a, x], [b, y]) => Number(y.active) - Number(x.active) || a.localeCompare(b, 'de'));
  return (
    <div className="narrow">
      <PageHead title="Kundenfarben" parent="einstellungen" />
      {!list.length && <Empty title="Noch keine Kunden">Trage bei einer Kostenstelle einen Kunden ein, dann kannst du ihm hier eine Farbe geben.</Empty>}
      {list.length > 0 && (
        <section className="card customers">
          {list.map(([name, { count, active }]) => {
            const color = data.settings.customerColors[name];
            return (
              <button key={name} type="button" className="list-row" onClick={() => setEditing(name)}>
                <i className={`dot ${color ? '' : 'unset'}`} style={color ? colorStyle(color) : undefined} aria-hidden="true" />
                <span>
                  {name}
                  <small>{[count === 1 ? '1 Kostenstelle' : `${count} Kostenstellen`, !active && 'inaktiv'].filter(Boolean).join(' · ')}</small>
                </span>
                {!color && <small>Farbe wählen</small>}
                <ChevronRight size={18} />
              </button>
            );
          })}
        </section>
      )}
      {editing !== null && <ColorDialog customer={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
