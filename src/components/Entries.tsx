import { useState } from 'react';
import { formatDay } from '../../shared/dates.ts';
import { formatNumber } from '../../shared/logic.ts';
import { NO_LOCATION, type Entry } from '../../shared/types.ts';
import { useStore } from '../store.tsx';
import { CenterDot } from './color.tsx';
import { EntryForm } from './EntryForm.tsx';
import { Modal } from './ui.tsx';

function EditEntry({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const { mutate } = useStore();
  return (
    <Modal title="Buchung ändern" onClose={onClose}>
      <EntryForm
        initial={entry}
        editDay
        submit={() => 'Speichern'}
        onSubmit={(e) => {
          void mutate({ update: [{ ...e, id: entry.id }] }, 'Buchung geändert');
          onClose();
        }}
      />
      <button
        type="button"
        className="btn danger wide"
        onClick={() => {
          void mutate({ remove: [entry.id] }, 'Buchung gelöscht');
          onClose();
        }}
      >
        Buchung löschen
      </button>
    </Modal>
  );
}

/** Buchungen zum Antippen. Mit `dated` steht das Datum davor. */
export function EntryList({ entries, dated }: { entries: Entry[]; dated?: boolean }) {
  const { centers } = useStore();
  const [editing, setEditing] = useState<Entry | null>(null);
  return (
    <>
      <ul className="entries">
        {entries.map((e) => {
          const c = centers.get(e.costCenterId);
          return (
            <li key={e.id}>
              <button type="button" onClick={() => setEditing(e)}>
                {dated && <span className="entry-day">{formatDay(e.day, { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' })}</span>}
                <b className="entry-hours">
                  {formatNumber(e.hours)}
                  <small> h</small>
                </b>
                <span className="entry-main">
                  <span>
                    <CenterDot center={c} /> {c?.name}
                  </span>
                  <small>{[e.location !== NO_LOCATION && e.location, e.nonChargeable && 'Non Chargeable', e.comment].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {editing && <EditEntry entry={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
