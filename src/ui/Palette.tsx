// Ctrl K: find a person by name, email or phone, or jump to a page.

import { useMemo, useState } from 'react';
import { PLAN_LABELS } from '../types';
import { matchesPerson } from '../lib/search';
import { useDirectory } from '../lib/directory';
import { go } from '../lib/router';
import { Icon, type IconName } from './Icon';
import { Avatar } from './kit';

export function Palette({ pages, onClose }: { pages: { key: string; label: string; icon: IconName }[]; onClose: () => void }) {
  const dir = useDirectory();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);

  const rows = useMemo(() => {
    const words = q.trim().toLowerCase();
    const people = !words ? [] : dir.accounts.filter((a) => matchesPerson(a, dir.emails.get(a.id) ?? null, words)).slice(0, 12);
    const places = pages.filter((p) => !words || p.label.toLowerCase().includes(words)).slice(0, words ? 4 : 20);
    return [
      ...people.map((p) => ({ key: p.id, label: dir.nameOf(p.id), side: p.role === 'client' ? PLAN_LABELS[p.plan] : p.role === 'coach' ? 'Coach' : 'Admin', mark: <Avatar p={p} size={28} />, open: () => go('members', p.id) })),
      ...places.map((p) => ({ key: p.key, label: p.label, side: 'Page', mark: <Icon name={p.icon} />, open: () => go(p.key) })),
    ];
  }, [q, dir, pages]);
  const on = Math.min(at, rows.length - 1);

  const choose = (i: number) => {
    onClose();
    rows[i]?.open();
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal palette" role="dialog" aria-modal="true" aria-label="Search">
        <input
          autoFocus role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={rows[on] ? `palette-${on}` : undefined}
          placeholder={dir.hasEmails ? 'Name, email, phone or a page' : 'Name, phone or a page'} aria-label="Search"
          value={q} onChange={(e) => (setQ(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') (e.preventDefault(), setAt(Math.min(rows.length - 1, on + 1)));
            else if (e.key === 'ArrowUp') (e.preventDefault(), setAt(Math.max(0, on - 1)));
            else if (e.key === 'Enter') choose(on);
          }}
        />
        <ul role="listbox" id="palette-list">
          {rows.map((r, i) => (
            <li key={r.key} id={`palette-${i}`} role="option" aria-selected={i === on} onMouseMove={() => setAt(i)} onClick={() => choose(i)}>
              {r.mark}
              <strong>{r.label}</strong>
              <span className="muted">{r.side}</span>
            </li>
          ))}
          {rows.length === 0 && <li className="muted" style={{ cursor: 'default' }}>Nobody and nothing matches "{q}"</li>}
        </ul>
      </div>
    </div>
  );
}
