import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { CLAIM_LABEL, OrderBadge, PLAY_COLS, PLAY_RENEWS, PaymentOrder, PlayBadge, PlaySub, TrialClaim, claimReason, planName } from '../components/memberMoney';
import { useDirectory } from '../lib/directory';
import { fetchAll } from '../lib/fetchAll';
import { ago, count, day, dayTime, downloadCsv, inr, whatsapp } from '../lib/format';
import { href } from '../lib/router';
import { Columns } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Empty, Figures, Loading, PageHead, Tabs } from '../ui/kit';

type TabKey = 'payments' | 'play' | 'unfinished' | 'trials';
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function Money() {
  const dir = useDirectory();
  const [orders, setOrders] = useState<PaymentOrder[] | null>(null);
  const [subs, setSubs] = useState<PlaySub[]>([]);
  const [claims, setClaims] = useState<TrialClaim[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('payments');

  useEffect(() => {
    Promise.all([
      fetchAll<PaymentOrder>((a, b) => supabase.from('payment_orders').select('id, user_id, plan, amount_inr, provider, status, created_at, paid_at').order('created_at', { ascending: false }).order('id').range(a, b)),
      fetchAll<PlaySub>((a, b) => supabase.from('play_subscriptions').select(PLAY_COLS).order('created_at', { ascending: false }).order('purchase_token').range(a, b)),
      fetchAll<TrialClaim>((a, b) => supabase.from('trial_claims').select('*').order('created_at', { ascending: false }).order('id').range(a, b)),
    ]).then(([o, p, t]) => {
      setSubs(p);
      setClaims(t);
      setOrders(o);
    }, (e: Error) => setError(e.message));
  }, []);

  const paid = useMemo(() => (orders ?? []).filter((o) => o.status === 'paid'), [orders]);
  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (11 - i), 1);
      const rows = paid.filter((o) => monthKey(new Date(o.paid_at ?? o.created_at)) === monthKey(d));
      return { label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), tick: d.toLocaleDateString('en-IN', { month: 'short' }), value: rows.reduce((s, o) => s + o.amount_inr, 0), n: rows.length };
    });
  }, [paid]);

  // Someone who opened a checkout and never paid for anything since: worth a message.
  const unfinished = useMemo(() => {
    const lastPaid = new Map<string, string>();
    for (const o of paid) if ((lastPaid.get(o.user_id) ?? '') < o.created_at) lastPaid.set(o.user_id, o.created_at);
    const by = new Map<string, { user: string; last: PaymentOrder; tries: number }>();
    for (const o of orders ?? []) {
      if (o.status === 'paid' || o.created_at < (lastPaid.get(o.user_id) ?? '')) continue;
      const row = by.get(o.user_id);
      if (row) row.tries++;
      else by.set(o.user_id, { user: o.user_id, last: o, tries: 1 });
    }
    return [...by.values()].filter((r) => (dir.byId.get(r.user)?.plan ?? 'free') === 'free');
  }, [orders, paid, dir.byId]);

  const total = paid.reduce((s, o) => s + o.amount_inr, 0);
  const renewing = subs.filter((s) => PLAY_RENEWS.includes(s.state) && !s.test_purchase);
  const person = (id: string | null) => (id && dir.byId.has(id) ? <a className="linklike" style={{ textDecoration: 'none' }} href={href('members', id, 'money')}>{dir.nameOf(id)}</a> : <span className="muted">Deleted account</span>);

  function download() {
    if (tab === 'play') downloadCsv('transformica-google-play', subs.map((s) => ({ Member: dir.nameOf(s.user_id), Plan: planName(s.plan), State: s.state, Until: s.expiry_time?.slice(0, 10), Trial: s.in_trial ? 'yes' : 'no', Order: s.latest_order_id, Test: s.test_purchase ? 'yes' : 'no' })));
    else if (tab === 'unfinished') downloadCsv('transformica-unfinished-checkouts', unfinished.map((u) => ({ Member: dir.nameOf(u.user), Phone: dir.byId.get(u.user)?.phone, Email: dir.emails.get(u.user), Plan: planName(u.last.plan), Tries: u.tries, 'Last try': u.last.created_at.slice(0, 10) })));
    else if (tab === 'trials') downloadCsv('transformica-free-trials', claims.map((c) => ({ Member: dir.nameOf(c.user_id), State: CLAIM_LABEL[c.status], Reason: claimReason(c.reason), Date: c.created_at.slice(0, 10) })));
    else downloadCsv('transformica-payments', (orders ?? []).filter((o) => o.status !== 'created').map((o) => ({ Member: dir.nameOf(o.user_id), Plan: planName(o.plan), Amount: o.amount_inr, State: o.status, Through: o.provider, Date: (o.paid_at ?? o.created_at).slice(0, 10) })));
  }

  const settled = (orders ?? []).filter((o) => o.status !== 'created');
  return (
    <>
      <PageHead title="Money"><button className="btn ghost" onClick={download} disabled={!orders}><Icon name="download" size={16} />Download this list</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The payments didn't load: {error}</div>}
      <Figures
        items={[
          { label: 'This month', value: orders ? inr(months[11].value) : '…', note: count(months[11].n, 'payment') },
          { label: 'Last month', value: orders ? inr(months[10].value) : '…', note: count(months[10].n, 'payment') },
          { label: 'All time', value: orders ? inr(total) : '…', note: count(paid.length, 'payment') },
          { label: 'Google Play', value: orders ? renewing.length : '…', note: renewing.length === 1 ? 'subscription renewing' : 'subscriptions renewing' },
        ]}
      />
      <section className="card">
        <h2>Paid per month</h2>
        {!orders ? <Loading rows={3} /> : <Columns data={months} format={(n) => (n >= 1000 ? `₹${(n / 1000).toLocaleString('en-IN')}k` : `₹${n}`)} read={(p) => <><b>{inr(p.value)}</b>, {p.label}</>} idle="Payments outside Google Play. Google's own sales reports are in Play Console, under Financial reports." />}
      </section>

      <Tabs value={tab} onChange={setTab} items={[
        { key: 'payments', label: 'Payments', count: settled.length }, { key: 'play', label: 'Google Play', count: subs.length },
        { key: 'unfinished', label: 'Unfinished checkouts', count: unfinished.length }, { key: 'trials', label: 'Free trials', count: claims.length },
      ]} />
      <section className="card">
        {!orders ? <Loading /> : tab === 'payments' ? (
          settled.length === 0 ? <Empty icon="money" title="No payments yet" /> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Member</th><th>Plan</th><th className="r">Amount</th><th>State</th><th>When</th></tr></thead>
              <tbody>{settled.map((o) => <tr key={o.id}><td>{person(o.user_id)}</td><td>{planName(o.plan)}</td><td className="r num">{inr(o.amount_inr)}</td><td><OrderBadge status={o.status} /></td><td className="muted">{dayTime(o.paid_at ?? o.created_at)}</td></tr>)}</tbody>
            </table></div>
          )
        ) : tab === 'play' ? (
          subs.length === 0 ? <Empty icon="money" title="No Google Play subscriptions yet">They show up here by themselves once the app is on the store.</Empty> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Member</th><th>Plan</th><th>State</th><th>Until</th><th>Order</th></tr></thead>
              <tbody>{subs.map((s) => <tr key={s.purchase_token}><td>{person(s.user_id)}</td><td>{planName(s.plan)}</td><td><PlayBadge sub={s} /></td><td className="muted">{day(s.expiry_time)}</td><td className="muted">{s.latest_order_id}</td></tr>)}</tbody>
            </table></div>
          )
        ) : tab === 'unfinished' ? (
          unfinished.length === 0 ? <Empty title="No unfinished checkouts">Everyone who opened a checkout has a plan.</Empty> : (
            <>
              <p className="muted" style={{ marginBottom: 6 }}>These members picked a plan, opened the payment page and never paid. A short message often helps.</p>
              <div className="table-scroll"><table>
                <thead><tr><th>Member</th><th>Wanted</th><th className="r">Tries</th><th>Last try</th><th /></tr></thead>
                <tbody>
                  {unfinished.map((u) => {
                    const wa = whatsapp(dir.byId.get(u.user)?.phone);
                    const email = dir.emails.get(u.user);
                    return (
                      <tr key={u.user}>
                        <td>{person(u.user)}</td><td>{planName(u.last.plan)}, {inr(u.last.amount_inr)}</td><td className="r num">{u.tries}</td><td className="muted">{ago(u.last.created_at)}</td>
                        <td><div className="row-actions">
                          {wa ? <a className="btn ghost small" href={wa} target="_blank" rel="noreferrer">WhatsApp</a> : email ? <a className="btn ghost small" href={`mailto:${email}`}>Email</a> : <span className="muted">No contact</span>}
                        </div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </>
          )
        ) : claims.length === 0 ? <Empty icon="clock" title="No free trials yet" /> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Member</th><th>State</th><th>Why</th><th>When</th></tr></thead>
            <tbody>{claims.map((c) => <tr key={c.id}><td>{person(c.user_id)}</td><td><span className={`badge ${c.status === 'active' ? 'ok' : c.status === 'revoked' ? 'bad' : 'dim'}`}>{CLAIM_LABEL[c.status]}</span></td><td className="muted">{claimReason(c.reason)}</td><td className="muted">{dayTime(c.created_at)}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}
