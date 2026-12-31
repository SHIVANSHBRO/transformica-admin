// Payments, Google Play and the free trial of one member.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { PLAN_LABELS, Profile } from '../types';
import { count, day, dayTime, inr } from '../lib/format';
import { Loading, useToast } from '../ui/kit';

export const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  paid: { label: 'Paid', tone: 'ok' },
  created: { label: 'Not finished', tone: 'dim' },
  failed: { label: 'Failed', tone: 'bad' },
  expired: { label: 'Expired', tone: 'dim' },
  trial_refused: { label: 'Trial refused', tone: 'warn' },
};

export const PLAY_STATE: Record<string, { label: string; tone: string }> = {
  SUBSCRIPTION_STATE_ACTIVE: { label: 'Active', tone: 'ok' },
  SUBSCRIPTION_STATE_CANCELED: { label: 'Cancelled, runs to its end', tone: 'warn' },
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: { label: 'Payment failing, still on', tone: 'bad' },
  SUBSCRIPTION_STATE_ON_HOLD: { label: 'On hold, payment failed', tone: 'bad' },
  SUBSCRIPTION_STATE_PAUSED: { label: 'Paused', tone: 'warn' },
  SUBSCRIPTION_STATE_EXPIRED: { label: 'Ended', tone: 'dim' },
  SUBSCRIPTION_STATE_PENDING: { label: 'Payment pending', tone: 'warn' },
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: { label: 'Pending payment dropped', tone: 'dim' },
};
/** States in which Google goes on charging, or trying to. */
export const PLAY_RENEWS = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_ON_HOLD'];

export type PlaySub = {
  purchase_token: string; user_id: string; plan: string; state: string; expiry_time: string | null; in_trial: boolean; trial_ok: boolean | null;
  latest_order_id: string | null; test_purchase: boolean; created_at: string;
};
export type PaymentOrder = { id: string; user_id: string; plan: string; amount_inr: number; provider: string; status: string; created_at: string; paid_at: string | null };
export const PLAY_COLS = 'purchase_token, user_id, plan, state, expiry_time, in_trial, trial_ok, latest_order_id, test_purchase, created_at';
export const planName = (p: string) => PLAN_LABELS[p as Profile['plan']] ?? p;

export function OrderBadge({ status }: { status: string }) {
  const s = ORDER_STATUS[status] ?? { label: status, tone: 'dim' };
  return <span className={`badge ${s.tone}`}>{s.label}</span>;
}

export function PlayBadge({ sub }: { sub: PlaySub }) {
  const s = PLAY_STATE[sub.state] ?? { label: sub.state, tone: 'dim' };
  return (
    <>
      <span className={`badge ${s.tone}`}>{s.label}</span>
      {sub.in_trial && <span className={`badge ${sub.trial_ok === false ? 'bad' : 'blue'}`} style={{ marginLeft: 6 }}>{sub.trial_ok === false ? 'Trial refused' : 'Free trial'}</span>}
      {sub.test_purchase && <span className="badge dim" style={{ marginLeft: 6 }}>Test</span>}
    </>
  );
}

export function MemberMoney({ member }: { member: Profile }) {
  const [orders, setOrders] = useState<PaymentOrder[] | null>(null);
  const [subs, setSubs] = useState<PlaySub[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    Promise.all([
      supabase.from('payment_orders').select('id, user_id, plan, amount_inr, provider, status, created_at, paid_at').eq('user_id', member.id).order('created_at', { ascending: false }),
      supabase.from('play_subscriptions').select(PLAY_COLS).eq('user_id', member.id).order('updated_at', { ascending: false }).limit(10),
    ]).then(([o, p]) => {
      if (gone) return;
      setError((o.error ?? p.error)?.message ?? null);
      setOrders((o.data as PaymentOrder[]) ?? []);
      setSubs((p.data as PlaySub[]) ?? []);
    });
    return () => void (gone = true);
  }, [member.id]);

  return (
    <div className="cols">
      <div>
        {error && <div className="error-box" style={{ marginBottom: 16 }}>{error}</div>}
        <section className="card">
          <h2>Google Play</h2>
          {!subs ? <Loading rows={2} /> : subs.length === 0 ? <p className="muted">Never bought through Google Play.</p> : (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Plan</th><th>State</th><th>Until</th><th>Order</th></tr></thead>
                <tbody>{subs.map((s) => <tr key={s.purchase_token}><td><strong>{planName(s.plan)}</strong></td><td><PlayBadge sub={s} /></td><td className="muted">{day(s.expiry_time)}</td><td className="muted">{s.latest_order_id}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {!!subs?.length && <p className="muted" style={{ marginTop: 10 }}>To refund or cancel, search the order in Play Console, under Order management. The plan here follows by itself.</p>}
        </section>
        <section className="card">
          <h2>Other payments</h2>
          {!orders ? <Loading rows={2} /> : orders.length === 0 ? <p className="muted">None.</p> : (
            <div className="table-scroll">
              <table>
                <thead><tr><th>When</th><th>Plan</th><th className="r">Amount</th><th>State</th></tr></thead>
                <tbody>{orders.map((o) => <tr key={o.id}><td className="muted">{dayTime(o.paid_at ?? o.created_at)}</td><td><strong>{planName(o.plan)}</strong></td><td className="r num">{inr(o.amount_inr)}</td><td><OrderBadge status={o.status} /></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <FreeTrial member={member} />
    </div>
  );
}

export type TrialClaim = {
  id: string; user_id: string | null; device_hash: string | null; payer_hashes: string[]; status: 'reserved' | 'active' | 'revoked' | 'released'; reason: string | null; created_at: string;
};
export const CLAIM_LABEL: Record<TrialClaim['status'], string> = { reserved: 'Checkout opened', active: 'Trial started', revoked: 'Trial refused', released: 'Cleared by an admin' };
export const claimReason = (r: string | null) => (!r ? '' : r === 'payer' ? 'Same UPI, card or phone number as another account' : r === 'device' ? 'Same phone as another account' : 'This account already had one');

/**
 * The one-trial-per-person record (0102). "Allow one more trial" sets
 * profiles.trial_override, which the checkout honours exactly once: for a
 * genuine case such as a shared family phone, never as a discount.
 */
function FreeTrial({ member }: { member: Profile }) {
  const toast = useToast();
  const [state, setState] = useState<{ claimedAt: string | null; override: boolean; claims: TrialClaim[]; shared: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [{ data: p, error: pe }, { data: mine, error: ce }] = await Promise.all([
      supabase.from('profiles').select('trial_claimed_at, trial_override').eq('id', member.id).single(),
      supabase.from('trial_claims').select('*').eq('user_id', member.id).order('created_at', { ascending: false }),
    ]);
    if (pe || ce) return setError((pe ?? ce)!.message);
    const claims = (mine as TrialClaim[]) ?? [];
    // Other accounts that used a trial on the same phone or with the same payer.
    const devices = [...new Set(claims.map((c) => c.device_hash).filter((d): d is string => !!d))];
    const payers = [...new Set(claims.flatMap((c) => c.payer_hashes ?? []))];
    const others = new Set<string>();
    const add = (rows: { user_id: string | null }[] | null) => (rows ?? []).forEach((r) => others.add(r.user_id ?? 'deleted'));
    if (devices.length) add((await supabase.from('trial_claims').select('user_id').in('device_hash', devices).or(`user_id.neq.${member.id},user_id.is.null`)).data);
    if (payers.length) add((await supabase.from('trial_claims').select('user_id').overlaps('payer_hashes', payers).or(`user_id.neq.${member.id},user_id.is.null`)).data);
    const pr = p as { trial_claimed_at: string | null; trial_override: boolean };
    setState({ claimedAt: pr.trial_claimed_at, override: pr.trial_override, claims, shared: others.size });
  }, [member.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function allow(on: boolean) {
    setBusy(true);
    const { error: e } = await supabase.from('profiles').update({ trial_override: on }).eq('id', member.id);
    setBusy(false);
    if (e) return toast(e.message, 'error');
    toast(on ? 'They can start one more free trial' : 'The extra trial is taken back');
    await load();
  }

  return (
    <section className="card">
      <h2>Free trial</h2>
      {error ? <div className="error-box">{error}</div> : !state ? <Loading rows={2} /> : (
        <div className="stack">
          <p>{state.claimedAt ? `Used on ${day(state.claimedAt)}.` : 'Not used yet.'}</p>
          {state.shared > 0 && <p><span className="badge warn">Shares a phone or payer with {count(state.shared, 'other account')}</span></p>}
          {state.claims.length > 0 && (
            <ul className="notes">
              {state.claims.slice(0, 5).map((c) => <li key={c.id}><strong>{CLAIM_LABEL[c.status]}</strong> <span className="muted">{day(c.created_at)}</span>{c.reason && <div className="muted">{claimReason(c.reason)}</div>}</li>)}
            </ul>
          )}
          {state.override && <p className="ok-box">One more free trial is allowed.</p>}
          <button className="btn ghost" disabled={busy} onClick={() => allow(!state.override)}>{busy ? 'Saving' : state.override ? 'Take back the extra trial' : 'Allow one more trial'}</button>
        </div>
      )}
    </section>
  );
}
