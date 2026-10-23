import { Fragment, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { PLAN_LABELS, Profile, displayName } from '../types';
import { ExpiryBadge } from '../pages/Members';

type Intake = {
  primary_goal: string | null;
  experience_level: string | null;
  training_days_per_week: number | null;
  dietary_preference: string | null;
  injuries: string | null;
  medical_conditions: string | null;
  completed: boolean;
};

type Vitals = {
  startWeight: number | null;
  currentWeight: number | null;
  bp: string | null;
  waist: number | null;
};

export function MemberDetail({
  member,
  coachName,
  onClose,
  onPatch,
}: {
  member: Profile;
  coachName: string | null;
  onClose: () => void;
  /** Keeps the members table in sync when a field is edited from in here. */
  onPatch?: (patch: Partial<Profile>) => void;
}) {
  const [intake, setIntake] = useState<Intake | null | undefined>(undefined);
  const [vitals, setVitals] = useState<Vitals | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [intakeRes, weightRes, sysRes, diaRes, measureRes] = await Promise.all([
        supabase.from('intake_forms').select('*').eq('user_id', member.id).maybeSingle(),
        supabase.from('vitals_log').select('value, recorded_at').eq('user_id', member.id).eq('metric_type', 'weight_kg').order('recorded_at'),
        supabase.from('vitals_log').select('value').eq('user_id', member.id).eq('metric_type', 'bp_systolic').order('recorded_at', { ascending: false }).limit(1),
        supabase.from('vitals_log').select('value').eq('user_id', member.id).eq('metric_type', 'bp_diastolic').order('recorded_at', { ascending: false }).limit(1),
        supabase.from('body_measurements').select('waist_cm').eq('user_id', member.id).order('recorded_at', { ascending: false }).limit(1),
      ]);
      if (cancelled) return;
      setIntake((intakeRes.data as Intake | null) ?? null);
      const weights = weightRes.data ?? [];
      setVitals({
        startWeight: member.start_weight_kg ?? (weights[0] ? Number(weights[0].value) : null),
        currentWeight: weights.length ? Number(weights[weights.length - 1].value) : null,
        bp: sysRes.data?.[0] && diaRes.data?.[0] ? `${Number(sysRes.data[0].value)}/${Number(diaRes.data[0].value)}` : null,
        waist: measureRes.data?.[0]?.waist_cm != null ? Number(measureRes.data[0].waist_cm) : null,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [member.id, member.plan]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 style={{ margin: 0 }}>{displayName(member)}</h2>
          <span className="badge dim">{PLAN_LABELS[member.plan]}</span>
          <ExpiryBadge date={member.plan_expires_at} />
          <div className="spacer" />
          <button className="btn ghost small" onClick={onClose}>Close</button>
        </div>

        <div className="detail-grid" style={{ marginTop: 14 }}>
          <Fact label="Phone" value={member.phone ?? '—'} />
          <Fact label="Coach" value={coachName ?? 'Unassigned'} />
          <Fact label="Joined" value={new Date(member.created_at).toLocaleDateString()} />
          <Fact label="Weight now" value={vitals?.currentWeight != null ? `${vitals.currentWeight} kg` : '—'} />
          <Fact label="Started at" value={vitals?.startWeight != null ? `${vitals.startWeight} kg` : '—'} />
          <Fact label="Target" value={member.target_weight_kg != null ? `${member.target_weight_kg} kg` : '—'} />
          <Fact label="Latest BP" value={vitals?.bp ?? '—'} />
          <Fact label="Waist" value={vitals?.waist != null ? `${vitals.waist} cm` : '—'} />
          <Fact label="Kcal target" value={member.daily_kcal_target != null ? `${member.daily_kcal_target}` : '—'} />
        </div>

        <StepGoal member={member} onPatch={onPatch} />
        <FreeTrial member={member} />
        <PlaySubscriptions memberId={member.id} />

        <h3 style={{ marginTop: 18 }}>Consultation form {intake === null && <span className="badge warn">not filled yet</span>}{intake?.completed && <span className="badge ok">completed</span>}</h3>
        {intake ? (
          <div className="detail-grid">
            <Fact label="Primary goal" value={intake.primary_goal ?? '—'} />
            <Fact label="Experience" value={intake.experience_level ?? '—'} />
            <Fact label="Days / week" value={intake.training_days_per_week != null ? String(intake.training_days_per_week) : '—'} />
            <Fact label="Diet" value={intake.dietary_preference ?? '—'} />
            <Fact label="Injuries" value={intake.injuries || 'None reported'} wide />
            <Fact label="Medical" value={intake.medical_conditions || 'None reported'} wide />
          </div>
        ) : intake === null ? (
          <p className="muted">Ask them to fill it from the app's side menu before their consultation.</p>
        ) : (
          <p className="muted">Loading…</p>
        )}

        <WorkoutLog memberId={member.id} />
        <DietLog memberId={member.id} />
      </div>
    </div>
  );
}

type TrialClaim = {
  id: string;
  user_id: string | null;
  device_hash: string | null;
  payer_hashes: string[];
  status: 'reserved' | 'active' | 'revoked' | 'released';
  reason: string | null;
  created_at: string;
};

const CLAIM_LABEL: Record<TrialClaim['status'], string> = {
  reserved: 'checkout opened',
  active: 'trial started',
  revoked: 'trial refused',
  released: 'cleared by admin',
};

/**
 * The one-trial-per-person record (0102). Shows whether this member has had
 * a free trial, any trial refused because their phone or payer had already
 * had one, and how many OTHER accounts share their phone or payer. "Allow one
 * more trial" sets profiles.trial_override, which create-subscription and the
 * webhook honour exactly once: for a genuine case such as a shared family
 * phone, never as a discount.
 */
function FreeTrial({ member }: { member: Profile }) {
  const [state, setState] = useState<{
    claimedAt: string | null;
    override: boolean;
    claims: TrialClaim[];
    sharedAccounts: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const [{ data: p, error: pe }, { data: mine, error: ce }] = await Promise.all([
      supabase.from('profiles').select('trial_claimed_at, trial_override').eq('id', member.id).single(),
      supabase.from('trial_claims').select('*').eq('user_id', member.id).order('created_at', { ascending: false }),
    ]);
    if (pe || ce) {
      setError((pe ?? ce)!.message.includes('trial_') ? 'Paste migration 0102 to see trial history.' : (pe ?? ce)!.message);
      return;
    }
    const claims = (mine as TrialClaim[]) ?? [];
    // Other accounts that used a trial on the same phone or with the same payer.
    const devices = [...new Set(claims.map((c) => c.device_hash).filter((d): d is string => !!d))];
    const payers = [...new Set(claims.flatMap((c) => c.payer_hashes ?? []))];
    const others = new Set<string>();
    if (devices.length) {
      const { data } = await supabase.from('trial_claims').select('user_id').in('device_hash', devices).or(`user_id.neq.${member.id},user_id.is.null`);
      (data ?? []).forEach((r) => others.add(r.user_id ?? 'deleted'));
    }
    if (payers.length) {
      const { data } = await supabase.from('trial_claims').select('user_id').overlaps('payer_hashes', payers).or(`user_id.neq.${member.id},user_id.is.null`);
      (data ?? []).forEach((r) => others.add(r.user_id ?? 'deleted'));
    }
    const pr = p as { trial_claimed_at: string | null; trial_override: boolean };
    setState({ claimedAt: pr.trial_claimed_at, override: pr.trial_override, claims, sharedAccounts: others.size });
  }

  useEffect(() => {
    setState(null);
    setError(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  async function setOverride(on: boolean) {
    setBusy(true);
    const { error: e } = await supabase.from('profiles').update({ trial_override: on }).eq('id', member.id);
    setBusy(false);
    if (e) return setError(e.message);
    await load();
  }

  return (
    <>
      <h3 style={{ marginTop: 18 }}>Free trial</h3>
      {error ? (
        <p className="muted">{error}</p>
      ) : !state ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <p style={{ margin: '4px 0' }}>
            {state.claimedAt
              ? <>Used on {new Date(state.claimedAt).toLocaleDateString()}.</>
              : <>Not used yet.</>}{' '}
            {state.override && <span className="badge ok">one more trial allowed</span>}{' '}
            {state.sharedAccounts > 0 && (
              <span className="badge warn">
                phone or payer shared with {state.sharedAccounts} other account{state.sharedAccounts === 1 ? '' : 's'}
              </span>
            )}
          </p>
          {state.claims.length > 0 && (
            <ul className="muted" style={{ margin: '4px 0 8px', paddingLeft: 18 }}>
              {state.claims.slice(0, 5).map((c) => (
                <li key={c.id}>
                  {new Date(c.created_at).toLocaleDateString()}: {CLAIM_LABEL[c.status]}
                  {c.reason ? ` (${c.reason === 'payer' ? 'same UPI / card / phone as another account' : c.reason === 'device' ? 'same phone as another account' : 'this account already had one'})` : ''}
                </li>
              ))}
            </ul>
          )}
          <button className="btn ghost small" disabled={busy} onClick={() => setOverride(!state.override)}>
            {busy ? 'Saving…' : state.override ? 'Cancel the extra trial' : 'Allow one more trial'}
          </button>
        </>
      )}
    </>
  );
}

type PlaySub = {
  purchase_token: string;
  plan: string;
  state: string;
  expiry_time: string | null;
  in_trial: boolean;
  trial_ok: boolean | null;
  latest_order_id: string | null;
  test_purchase: boolean;
};

const PLAY_STATE: Record<string, string> = {
  SUBSCRIPTION_STATE_ACTIVE: 'active',
  SUBSCRIPTION_STATE_CANCELED: 'cancelled, running to its end date',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'payment failing (grace period)',
  SUBSCRIPTION_STATE_ON_HOLD: 'on hold: payment failed',
  SUBSCRIPTION_STATE_PAUSED: 'paused',
  SUBSCRIPTION_STATE_EXPIRED: 'ended',
  SUBSCRIPTION_STATE_PENDING: 'payment pending',
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: 'pending payment abandoned',
};

/**
 * Google Play subscriptions (0106), as last read from Google by play-verify /
 * play-rtdn. Read-only here: refunds and cancellations happen in Play Console
 * (Order management → search the order ID), and Google's notification then
 * updates the member's plan by itself.
 */
function PlaySubscriptions({ memberId }: { memberId: string }) {
  const [subs, setSubs] = useState<PlaySub[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSubs(null);
    setError(null);
    supabase
      .from('play_subscriptions')
      .select('purchase_token, plan, state, expiry_time, in_trial, trial_ok, latest_order_id, test_purchase')
      .eq('user_id', memberId)
      .order('updated_at', { ascending: false })
      .limit(5)
      .then(({ data, error: e }) => {
        if (cancelled) return;
        if (e) setError(e.message.includes('play_subscriptions') ? 'Paste migration 0106 to see Google Play subscriptions.' : e.message);
        else setSubs((data as PlaySub[]) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  if (subs && subs.length === 0) return null; // never bought through Play: nothing to show
  return (
    <>
      <h3 style={{ marginTop: 18 }}>Google Play</h3>
      {error ? (
        <p className="muted">{error}</p>
      ) : !subs ? (
        <p className="muted">Loading…</p>
      ) : (
        <ul style={{ margin: '4px 0 8px', paddingLeft: 18 }}>
          {subs.map((s) => (
            <li key={s.purchase_token}>
              {PLAN_LABELS[s.plan as Profile['plan']] ?? s.plan}: {PLAY_STATE[s.state] ?? s.state}
              {s.expiry_time ? `, until ${new Date(s.expiry_time).toLocaleDateString()}` : ''}
              {s.in_trial ? (s.trial_ok === false ? ' · trial refused' : ' · free trial') : ''}
              {s.test_purchase ? ' · test purchase' : ''}
              {s.latest_order_id ? <span className="muted"> · order {s.latest_order_id}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Server-side bounds from coach_set_step_goal (migration 0022/0056). Mirrored
// here only so a bad number is rejected before the round trip — the function is
// still the authority, and clearing sends null (member falls back to 10,000).
const STEP_MIN = 1000;
const STEP_MAX = 50000;

/**
 * Daily step goal. Written through the same `coach_set_step_goal` RPC the coach
 * app uses rather than a direct profiles UPDATE: the function is
 * security-definer and scoped to this one column, so the range check can't be
 * bypassed and the two surfaces can't drift apart.
 */
function StepGoal({ member, onPatch }: { member: Profile; onPatch?: (patch: Partial<Profile>) => void }) {
  const [goal, setGoal] = useState<number | null>(member.daily_steps_target ?? null);
  const [input, setInput] = useState(member.daily_steps_target != null ? String(member.daily_steps_target) : '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  // The modal is remounted per member, but a parent re-render with a fresh row
  // (after a save elsewhere) should still win over stale local state.
  useEffect(() => {
    setGoal(member.daily_steps_target ?? null);
    setInput(member.daily_steps_target != null ? String(member.daily_steps_target) : '');
    setNote(null);
  }, [member.id, member.daily_steps_target]);

  async function write(steps: number | null) {
    setBusy(true);
    setNote(null);
    const { error } = await supabase.rpc('coach_set_step_goal', { target_client: member.id, steps });
    setBusy(false);
    if (error) {
      setNote({ text: error.message, bad: true });
      return;
    }
    setGoal(steps);
    onPatch?.({ daily_steps_target: steps });
    setNote({ text: steps == null ? 'Cleared — back to the 10,000 default.' : `Saved. ${member.first_name} sees ${steps.toLocaleString('en-IN')} on their home screen.` });
  }

  function save() {
    const v = Number(input.replace(/[^\d]/g, ''));
    if (!Number.isFinite(v) || v < STEP_MIN || v > STEP_MAX) {
      setNote({ text: `Enter a goal between ${STEP_MIN.toLocaleString('en-IN')} and ${STEP_MAX.toLocaleString('en-IN')}.`, bad: true });
      return;
    }
    write(v);
  }

  return (
    <>
      <h3 style={{ marginTop: 18 }}>Daily step goal</h3>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <input
          type="number"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="10000"
          min={STEP_MIN}
          max={STEP_MAX}
          step={500}
          style={{ width: 140 }}
        />
        <button className="btn small" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Set goal'}</button>
        {goal != null && (
          <button className="btn ghost small" onClick={() => write(null)} disabled={busy}>Clear</button>
        )}
      </div>
      <p className="muted" style={{ marginTop: 6, color: note?.bad ? '#c0392b' : undefined }}>
        {note?.text ?? (goal != null ? `Current: ${goal.toLocaleString('en-IN')} steps/day.` : 'No goal set — the member sees the 10,000 default.')}
      </p>
    </>
  );
}

type LoggedSet = { weightKg: number; reps: number; rir: number | null };
type LoggedDay = {
  date: string;
  exercises: { name: string; sets: LoggedSet[] }[];
  totalSets: number;
  volumeKg: number;
  avgRir: number | null;
};

function repsOf(reps: string | null): number {
  const m = reps?.match(/\d+/g);
  return m ? Math.max(...m.map(Number)) : 0;
}

// What the member actually trained, last 30 days. Read with the admin's own
// session — workout_logs already has an admin select policy, no service key.
function WorkoutLog({ memberId }: { memberId: string }) {
  const [days, setDays] = useState<LoggedDay[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const since = new Date();
      since.setDate(since.getDate() - 30);
      const { data } = await supabase
        .from('workout_logs')
        .select(
          'completed_at, actual_sets, actual_reps, actual_weight_kg, rir, plan_exercise:workout_plan_exercises(exercise:exercises(name))'
        )
        .eq('client_id', memberId)
        .gte('completed_at', since.toISOString())
        .order('completed_at', { ascending: false });
      if (cancelled) return;

      type Raw = {
        completed_at: string;
        actual_sets: number | null;
        actual_reps: string | null;
        actual_weight_kg: number | null;
        rir: number | null;
        plan_exercise: { exercise: { name: string } | null } | null;
      };

      const byDay = new Map<string, Map<string, LoggedSet[]>>();
      for (const row of ((data ?? []) as unknown as Raw[])) {
        const name = row.plan_exercise?.exercise?.name;
        if (!name) continue;
        const day = row.completed_at.slice(0, 10);
        const dayMap = byDay.get(day) ?? new Map<string, LoggedSet[]>();
        const sets = dayMap.get(name) ?? [];
        for (let i = 0; i < (row.actual_sets ?? 1); i++) {
          sets.push({ weightKg: row.actual_weight_kg ?? 0, reps: repsOf(row.actual_reps), rir: row.rir });
        }
        dayMap.set(name, sets);
        byDay.set(day, dayMap);
      }

      setDays(
        [...byDay.entries()]
          .map(([date, exMap]) => {
            const exercises = [...exMap.entries()].map(([name, sets]) => ({ name, sets }));
            const all = exercises.flatMap((e) => e.sets);
            const rated = all.filter((s) => s.rir != null);
            return {
              date,
              exercises,
              totalSets: all.length,
              volumeKg: Math.round(all.reduce((sum, s) => sum + s.weightKg * s.reps, 0)),
              avgRir: rated.length ? Math.round((rated.reduce((sum, s) => sum + s.rir!, 0) / rated.length) * 10) / 10 : null,
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date))
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  return (
    <>
      <h3 style={{ marginTop: 18 }}>Workout log <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>last 30 days</span></h3>
      {days === null && <p className="muted">Loading…</p>}
      {days?.length === 0 && <p className="muted">Nothing logged in the last 30 days.</p>}
      {days && days.length > 0 && (
        <table>
          <thead>
            <tr><th>Day</th><th>Sets</th><th>Volume</th><th>Avg RIR</th><th></th></tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <Fragment key={d.date}>
                <tr>
                  <td><strong>{new Date(d.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong></td>
                  <td>{d.totalSets}</td>
                  <td>{d.volumeKg.toLocaleString('en-IN')} kg</td>
                  {/* Everything at or near failure is the signal worth flagging. */}
                  <td>{d.avgRir != null ? <span className={`badge ${d.avgRir <= 0.5 ? 'warn' : 'dim'}`}>{d.avgRir}</span> : <span className="muted">—</span>}</td>
                  <td>
                    <button className="btn ghost small" onClick={() => setOpen(open === d.date ? null : d.date)}>
                      {open === d.date ? 'Hide' : 'Sets'}
                    </button>
                  </td>
                </tr>
                {open === d.date && (
                  <tr>
                    <td colSpan={5}>
                      {d.exercises.map((e) => (
                        <div key={e.name} style={{ marginBottom: 6 }}>
                          <strong>{e.name}</strong>
                          <span className="muted" style={{ marginLeft: 8 }}>
                            {e.sets.map((s) => `${s.weightKg || 0}×${s.reps}${s.rir != null ? ` @${s.rir}` : ''}`).join('  ·  ')}
                          </span>
                        </div>
                      ))}
                      <p className="muted" style={{ margin: 0, fontSize: 12 }}>@n = reps left in the tank. @0 = went to failure.</p>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

type DietDay = { date: string; kcal: number; protein: number; carbs: number; fat: number; meals: number };

// Daily nutrition rollup, last 14 days — enough to see adherence without
// drowning the modal in individual meal rows.
function DietLog({ memberId }: { memberId: string }) {
  const [days, setDays] = useState<DietDay[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const since = new Date();
      since.setDate(since.getDate() - 14);
      const { data } = await supabase
        .from('nutrition_log')
        .select('logged_at, kcal, protein_g, carbs_g, fat_g')
        .eq('user_id', memberId)
        .gte('logged_at', since.toISOString())
        .order('logged_at', { ascending: false });
      if (cancelled) return;

      const byDay = new Map<string, DietDay>();
      for (const r of (data ?? []) as { logged_at: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }[]) {
        const day = r.logged_at.slice(0, 10);
        const d = byDay.get(day) ?? { date: day, kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 };
        d.kcal += r.kcal ?? 0;
        d.protein += Number(r.protein_g) || 0;
        d.carbs += Number(r.carbs_g) || 0;
        d.fat += Number(r.fat_g) || 0;
        d.meals += 1;
        byDay.set(day, d);
      }
      setDays([...byDay.values()].sort((a, b) => b.date.localeCompare(a.date)));
    })();
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  return (
    <>
      <h3 style={{ marginTop: 18 }}>Diet log <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>last 14 days</span></h3>
      {days === null && <p className="muted">Loading…</p>}
      {days?.length === 0 && <p className="muted">No meals logged in the last 14 days.</p>}
      {days && days.length > 0 && (
        <table>
          <thead>
            <tr><th>Day</th><th>Meals</th><th>Kcal</th><th>Protein</th><th>Carbs</th><th>Fat</th></tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td><strong>{new Date(d.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong></td>
                <td>{d.meals}</td>
                <td>{Math.round(d.kcal).toLocaleString('en-IN')}</td>
                <td>{Math.round(d.protein)} g</td>
                <td>{Math.round(d.carbs)} g</td>
                <td>{Math.round(d.fat)} g</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Fact({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <div className="muted" style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontWeight: 600, marginTop: 2 }}>{value}</div>
    </div>
  );
}
