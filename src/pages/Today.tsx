import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { PLAN_LABELS } from '../types';
import { useDirectory } from '../lib/directory';
import { ago, count, inr, isoDay } from '../lib/format';
import { useQueue, type QueueItem } from '../lib/queue';
import { href } from '../lib/router';
import { Columns } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Avatar, Chips, Empty, Figures, Loading, PageHead } from '../ui/kit';

const GROUP_LABEL: Record<QueueItem['group'], string> = {
  reply: 'Messages', plan: 'First plans', note: 'Follow-ups', payment: 'Payments', order: 'Orders',
  renewal: 'Renewals', coach: 'No coach', feedback: 'Feedback', food: 'Foods',
};
const SHOWN = 12;

type DayRow = { day: string; logging: number; joined: number };

export function Today() {
  const dir = useDirectory();
  const queue = useQueue();
  const [group, setGroup] = useState<QueueItem['group'] | 'all'>('all');
  const [more, setMore] = useState(false);
  const [days, setDays] = useState<DayRow[] | null | 'missing'>(null);
  const [earned, setEarned] = useState<{ now: number; before: number } | null>(null);

  useEffect(() => {
    supabase.rpc('admin_daily_activity', { p_days: 28 }).then(({ data, error }) => setDays(error ? 'missing' : ((data as DayRow[]) ?? [])));
    const d = new Date();
    const start = new Date(d.getFullYear(), d.getMonth(), 1);
    const before = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    supabase.from('payment_orders').select('amount_inr, paid_at').eq('status', 'paid').gte('paid_at', before.toISOString()).then(({ data }) => {
      const sum = (rows: { amount_inr: number }[]) => rows.reduce((s, r) => s + r.amount_inr, 0);
      const rows = (data as { amount_inr: number; paid_at: string }[]) ?? [];
      setEarned({ now: sum(rows.filter((r) => new Date(r.paid_at) >= start)), before: sum(rows.filter((r) => new Date(r.paid_at) < start)) });
    });
  }, []);

  const paying = dir.members.filter((m) => m.plan !== 'free');
  const newThisWeek = dir.members.filter((m) => Date.now() - new Date(m.created_at).getTime() < 7 * 86400000);
  const seenThisWeek = dir.activity ? dir.members.filter((m) => {
    const at = dir.activity!.get(m.id)?.lastSeen;
    return at && Date.now() - new Date(at).getTime() < 7 * 86400000;
  }).length : null;

  const groups = useMemo(() => {
    const n = new Map<QueueItem['group'], number>();
    queue.items.forEach((i) => n.set(i.group, (n.get(i.group) ?? 0) + 1));
    return n;
  }, [queue.items]);
  // A filter whose last item was just dealt with falls back to everything.
  const on = group !== 'all' && !groups.has(group) ? 'all' : group;
  const items = queue.items.filter((i) => on === 'all' || i.group === on);
  const late = queue.items.filter((i) => i.late).length;

  const hour = new Date().getHours();
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <>
      <PageHead title={hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'} sub={date} />

      {dir.error && <div className="error-box" style={{ marginBottom: 16 }}>The members didn't load: {dir.error} <button className="btn ghost small" onClick={dir.reload}>Try again</button></div>}

      <Figures
        items={[
          { label: 'Members', value: dir.loading ? '…' : dir.members.length.toLocaleString('en-IN'), note: `${newThisWeek.length} joined this week` },
          { label: 'Paying', value: dir.loading ? '…' : paying.length, note: ['pro_max', 'pro', 'lite'].map((p) => [paying.filter((m) => m.plan === p).length, PLAN_LABELS[p as 'pro']] as const).filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`).join(', ') || 'Nobody yet' },
          ...(seenThisWeek != null ? [{ label: 'Opened the app this week', value: seenThisWeek, note: dir.members.length ? `${Math.round((seenThisWeek / dir.members.length) * 100)}% of members` : '' }] : []),
          { label: 'Paid this month', value: earned ? inr(earned.now) : '…', note: earned ? `${inr(earned.before)} last month, without Google Play` : '' },
        ]}
      />

      <div className="cols">
        <section className="card">
          <div className="card-head">
            <h2>Needs you</h2>
            {late > 0 && <span className="badge bad">{late} late</span>}
            <div className="spacer" />
            {queue.hidden > 0 && <button className="linklike muted" onClick={queue.showHidden}>Show {queue.hidden} hidden</button>}
            <button className="btn ghost small" onClick={() => void queue.reload()}>Refresh</button>
          </div>
          {groups.size > 1 && (
            <div style={{ marginBottom: 14 }}>
              <Chips value={on} onChange={(k) => (setGroup(k), setMore(false))} items={[{ key: 'all' as const, label: 'All', count: queue.items.length }, ...[...groups].map(([k, n]) => ({ key: k, label: GROUP_LABEL[k], count: n }))]} />
            </div>
          )}
          {queue.error ? (
            <div className="error-box">This list didn't load: {queue.error}</div>
          ) : queue.loading || dir.loading ? (
            <Loading />
          ) : items.length === 0 ? (
            <Empty title="Nothing is waiting">New messages, orders, renewals and follow-ups show up here.</Empty>
          ) : (
            <>
              <ul className="todo">
                {items.slice(0, more ? undefined : SHOWN).map((i) => (
                  <li key={i.key}>
                    <span className={`kind ${i.tone}`}><Icon name={i.icon} size={18} /></span>
                    <div className="what">
                      <div><strong>{i.title}</strong></div>
                      <div className="muted">{i.detail}</div>
                    </div>
                    <span className={`since${i.late ? ' late' : ''}`}>{i.when}</span>
                    <div className="row-actions">
                      <a className="btn ghost small" href={i.action.href} {...(i.action.external ? { target: '_blank', rel: 'noreferrer' } : {})}>{i.action.label}</a>
                      <button className="btn ghost small square" style={{ width: 32 }} onClick={() => queue.hide(i.key)} aria-label={`Hide for a week: ${i.title}`} title="Hide for a week"><Icon name="close" size={15} /></button>
                    </div>
                  </li>
                ))}
              </ul>
              {items.length > SHOWN && !more && <button className="btn ghost" style={{ width: '100%', marginTop: 12 }} onClick={() => setMore(true)}>Show {items.length - SHOWN} more</button>}
            </>
          )}
        </section>

        <div>
          <section className="card">
            <h2>Members logging</h2>
            {days === null ? <Loading rows={3} /> : days === 'missing' ? (
              <p className="muted">Paste migration 0114 to see how many members use the app each day.</p>
            ) : (
              <Columns
                height={150}
                data={days.map((d, i) => {
                  const at = new Date(`${d.day}T00:00:00`);
                  return {
                    label: at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }), value: d.logging, dim: d.day === isoDay(),
                    tick: i % 7 === 0 ? at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : undefined,
                  };
                })}
                read={(p) => <><b>{count(p.value, 'member')}</b>, {p.label}</>}
                idle={<><b>{(days.slice(0, -1).reduce((s, d) => s + d.logging, 0) / Math.max(1, days.length - 1)).toFixed(1)}</b> a day on average, last 4 weeks</>}
              />
            )}
          </section>
          <section className="card">
            <div className="card-head"><h2>New members</h2><div className="spacer" /><a className="btn ghost small" href={href('members')}>All members</a></div>
            {dir.loading ? <Loading rows={4} /> : dir.members.length === 0 ? <p className="muted">Nobody has signed up yet.</p> : (
              <div className="stack" style={{ gap: 12 }}>
                {dir.members.slice(0, 5).map((m) => (
                  <div className="person" key={m.id}>
                    <Avatar p={m} />
                    <div style={{ flex: 1 }}>
                      <a href={href('members', m.id)} className="linklike" style={{ textDecoration: 'none' }}>{dir.nameOf(m.id)}</a>
                      <div className="muted">{ago(m.created_at)}</div>
                    </div>
                    <span className={`badge ${m.plan === 'free' ? 'dim' : 'blue'}`}>{PLAN_LABELS[m.plan]}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
