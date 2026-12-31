// The pieces every page is built from.

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { Profile, daysUntil } from '../types';
import { personName } from '../lib/directory';

/* ---------- messages ---------- */

type ToastFn = (message: string, kind?: 'ok' | 'error') => void;
const ToastContext = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastContext);

type Ask = { title: string; body?: ReactNode; action: string; danger?: boolean };
const ConfirmContext = createContext<(a: Ask) => Promise<boolean>>(async () => false);
/** `if (!(await confirm({ title, body, action: 'Delete', danger: true }))) return;` */
export const useConfirm = () => useContext(ConfirmContext);

export function KitProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error'; id: number } | null>(null);
  const [ask, setAsk] = useState<(Ask & { done: (yes: boolean) => void }) | null>(null);

  const show = useCallback<ToastFn>((message, kind = 'ok') => setToast({ message, kind, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const confirm = useCallback((a: Ask) => new Promise<boolean>((done) => setAsk({ ...a, done })), []);
  const answer = (yes: boolean) => {
    ask?.done(yes);
    setAsk(null);
  };

  return (
    <ToastContext.Provider value={show}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        {ask && (
          <Modal title={ask.title} slim onClose={() => answer(false)}>
            {ask.body && <div style={{ color: 'var(--slate)' }}>{ask.body}</div>}
            <div className="row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
              <button className="btn ghost" onClick={() => answer(false)} autoFocus>Cancel</button>
              <button className={`btn${ask.danger ? ' danger solid' : ''}`} onClick={() => answer(true)}>{ask.action}</button>
            </div>
          </Modal>
        )}
        <div role="status" aria-live="polite">
          {toast && <div className={`toast${toast.kind === 'error' ? ' error' : ''}`}>{toast.message}</div>}
        </div>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}

/* ---------- windows ---------- */

export function Modal({ title, onClose, children, slim, className = '' }: { title: string; onClose: () => void; children: ReactNode; slim?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab' || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select,textarea')].filter((x) => x.offsetParent);
      const [first, last] = [stops[0], stops[stops.length - 1]];
      if (!first) return;
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal ${slim ? 'slim' : ''} ${className}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} style={{ outline: 'none' }}>
        <div className="row" style={{ marginBottom: 12, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <h2 id={id} style={{ margin: 0, flex: 1 }}>{title}</h2>
          <button className="btn ghost small square" style={{ width: 32 }} onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- page parts ---------- */

const HeadTools = createContext<ReactNode>(null);
export const HeadToolsProvider = HeadTools.Provider;

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  const tools = useContext(HeadTools);
  useEffect(() => {
    document.title = `${title} · Transformica Admin`;
  }, [title]);
  return (
    <header className="head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="head-tools">
        {children}
        {tools}
      </div>
    </header>
  );
}

export function Tabs<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; count?: number }[] }) {
  return (
    <div className="seg" role="tablist">
      {items.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count != null && <span className="num">{t.count.toLocaleString('en-IN')}</span>}
        </button>
      ))}
    </div>
  );
}

export function Chips<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; count?: number }[] }) {
  return (
    <div className="row" style={{ gap: 7 }}>
      {items.map((t) => (
        <button key={t.key} aria-pressed={value === t.key} className={`chip${value === t.key ? ' active' : ''}`} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count != null && <span className="num">{t.count.toLocaleString('en-IN')}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

export function Empty({ icon = 'check', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={26} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Loading" style={{ padding: '8px 0' }}>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ width: `${92 - ((i * 17) % 40)}%` }} />)}
    </div>
  );
}

export function Figures({ items, tight }: { items: { label: string; value: ReactNode; note?: ReactNode }[]; tight?: boolean }) {
  return (
    <dl className={`figs${tight ? ' tight' : ''}`} style={{ marginTop: 0 }}>
      {items.map((f) => (
        <div className="fig" key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}{f.note && <small>{f.note}</small>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="fact-label">{label}</div>
      <div className="fact-value">{value}</div>
    </div>
  );
}

export function Avatar({ p, size = 34 }: { p: Pick<Profile, 'first_name' | 'last_name' | 'avatar_url'>; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  // A member's picture is a private path; only a full address can be shown here.
  if (p.avatar_url && /^https?:/.test(p.avatar_url) && !broken) return <img className="ava" src={p.avatar_url} alt="" style={style} onError={() => setBroken(true)} />;
  return <span className="ava" style={style} aria-hidden="true">{personName(p)[0].toUpperCase()}</span>;
}

/** When a paid plan runs out. */
export function EndsBadge({ date }: { date: string | null }) {
  const d = daysUntil(date);
  if (d === null) return <span className="badge dim">No end date</span>;
  if (d < 0) return <span className="badge bad">Ended {-d} {d === -1 ? 'day' : 'days'} ago</span>;
  if (d === 0) return <span className="badge bad">Ends today</span>;
  return <span className={`badge ${d <= 7 ? 'warn' : 'ok'}`}>{d} {d === 1 ? 'day' : 'days'} left</span>;
}
