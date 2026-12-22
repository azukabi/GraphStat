import { useEffect, useState, type ReactNode } from 'react';

export function Modal({
  title,
  children,
  onOk,
  onCancel,
  okLabel = 'OK',
  okDisabled,
  width = 560,
  extraButtons,
  onApply,
}: {
  title: string;
  children: ReactNode;
  onOk?: () => void;
  onCancel: () => void;
  okLabel?: string;
  okDisabled?: boolean;
  width?: number;
  extraButtons?: ReactNode;
  onApply?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" style={{ width }} role="dialog" aria-label={title}>
        <div className="modal-head">{title}</div>
        <div className="modal-body">{children}</div>
        <div className="modal-foot">
          {extraButtons}
          <span style={{ flex: 1 }} />
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          {onApply && (
            <button className="btn" onClick={onApply}>
              Apply
            </button>
          )}
          {onOk && (
            <button className="btn primary" onClick={onOk} disabled={okDisabled}>
              {okLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, children, initial }: { tabs: { id: T; label: string }[]; children: (tab: T) => ReactNode; initial?: T }) {
  const [tab, setTab] = useState<T>(initial ?? tabs[0].id);
  return (
    <div className="tabs">
      <div className="tab-list" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-body">{children(tab)}</div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-ctl">{children}</span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function NumberInput({ value, onChange, min, max, step, allowEmpty, placeholder, className }: { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; allowEmpty?: boolean; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  return (
    <input
      className={`inp num${className ? ` ${className}` : ''}`}
      type="text"
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        if (t === '' && allowEmpty) return onChange(null);
        const n = Number(t);
        if (Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
      }}
      step={step}
    />
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input className="inp color" type="color" value={value} onChange={(e) => onChange(e.target.value)} />;
}
