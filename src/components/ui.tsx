import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { localDay, shiftSpan, spanLabel, spanStart, type Day, type Span } from '../../shared/dates.ts';
import type { Category } from '../../shared/types.ts';
import { parseNumber } from '../../shared/validate.ts';
import { back } from '../router.ts';

export function PageHead({ title, parent, children }: { title: string; parent?: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      {parent !== undefined && (
        <button type="button" className="icon-btn" onClick={() => back(parent)} aria-label="Zurück">
          <ArrowLeft size={22} />
        </button>
      )}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

/** Farbpunkt der Kategorie. Der Name steht immer daneben. */
export const Dot = ({ category }: { category: Category | undefined }) => <i className="dot" data-cat={category} aria-hidden="true" />;

export function Segmented<T extends string>(props: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={v === props.value} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ on, onClick, children, radio }: { on: boolean; onClick: () => void; children: ReactNode; radio?: boolean }) {
  return (
    <button type="button" className={`chip ${on ? 'on' : ''}`} onClick={onClick} {...(radio ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on })}>
      {children}
    </button>
  );
}

export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="toggle-row" onClick={() => onChange(!on)}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <i className="toggle">
        <b />
      </i>
    </button>
  );
}

export function Labeled({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="labeled">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small>{hint}</small>}
    </div>
  );
}

/** Zahleneingabe mit Komma oder Punkt. Meldet null für leer und undefined für ungültig. */
export function NumberInput(props: { value: number | null | undefined; onChange: (n: number | null | undefined) => void; id?: string; label?: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (props.value == null ? '' : String(props.value).replace('.', ','));
  return (
    <input
      id={props.id}
      aria-label={props.label}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder={props.placeholder}
      aria-invalid={parseNumber(text) === undefined}
      value={text}
      onChange={(e) => {
        setDraft(e.target.value);
        props.onChange(parseNumber(e.target.value));
      }}
      onBlur={() => parseNumber(text) !== undefined && setDraft(null)}
    />
  );
}

/** Löschen erst nach zweitem Tippen, ohne Systemdialog */
export function ConfirmButton({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className={`btn danger ${armed ? 'armed' : ''}`} onBlur={() => setArmed(false)} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={22} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function SpanPager({ span, day, onChange }: { span: Span; day: Day; onChange: (day: Day) => void }) {
  const today = localDay(new Date());
  const current = spanStart(today, span) === spanStart(day, span);
  return (
    <div className="pager">
      <button type="button" className="icon-btn" onClick={() => onChange(shiftSpan(day, span, -1))} aria-label="Vorheriger Zeitraum">
        <ChevronLeft size={22} />
      </button>
      <strong aria-live="polite">{spanLabel(day, span)}</strong>
      <button type="button" className="icon-btn" onClick={() => onChange(shiftSpan(day, span, 1))} aria-label="Nächster Zeitraum">
        <ChevronRight size={22} />
      </button>
      {!current && (
        <button type="button" className="btn small" onClick={() => onChange(today)}>
          Heute
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
