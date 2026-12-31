import { useState } from 'react';
import { PLAN_LABELS, Profile } from '../types';
import { useDirectory } from '../lib/directory';
import { matchesPerson } from '../lib/search';

/** Search and tick members. People on a paid plan come first. */
export function MemberPicker({ clients, checked, onChange }: { clients: Profile[]; checked: Set<string>; onChange: (next: Set<string>) => void }) {
  const dir = useDirectory();
  const [q, setQ] = useState('');
  const visible = clients
    .filter((c) => matchesPerson(c, dir.emails.get(c.id) ?? null, q))
    .sort((a, b) => Number(b.plan !== 'free') - Number(a.plan !== 'free') || dir.nameOf(a.id).localeCompare(dir.nameOf(b.id)));

  function toggle(id: string) {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  }

  return (
    <div>
      <div className="row">
        <input type="search" className="grow" autoFocus aria-label="Search members" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        {/* Adds to what is ticked, so ticking two searches after each other keeps both. */}
        <button type="button" className="btn ghost small" onClick={() => onChange(new Set([...checked, ...visible.map((c) => c.id)]))}>Tick all{q ? ' shown' : ''}</button>
        <button type="button" className="btn ghost small" disabled={checked.size === 0} onClick={() => onChange(new Set())}>Clear</button>
      </div>
      <div style={{ marginTop: 10, maxHeight: '40vh', overflowY: 'auto', border: '1px solid var(--hairline)', borderRadius: 10 }}>
        {visible.map((c) => (
          <label key={c.id} className="row" style={{ gap: 4, cursor: 'pointer', padding: '8px 12px', borderBottom: '1px solid var(--hairline)', background: checked.has(c.id) ? 'var(--blue-tint)' : undefined, flexWrap: 'nowrap' }}>
            <input type="checkbox" checked={checked.has(c.id)} onChange={() => toggle(c.id)} />
            <strong style={{ flex: 1, minWidth: 0 }}>{dir.nameOf(c.id)}</strong>
            <span className="muted num">{c.phone}</span>
            <span className={`badge ${c.plan === 'free' ? 'dim' : 'blue'}`} style={{ marginLeft: 8 }}>{PLAN_LABELS[c.plan]}</span>
          </label>
        ))}
        {visible.length === 0 && <p className="muted" style={{ padding: 12 }}>No member matches.</p>}
      </div>
    </div>
  );
}
