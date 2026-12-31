import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase, adminOp } from '../supabase';
import { CoachLink, DietPlan, PLAN_LABELS, Profile, WorkoutPlan, daysUntil } from '../types';
import { FoodLog, FormChecks, TrainingLog } from '../components/memberLogs';
import { MemberMoney, PLAY_RENEWS } from '../components/memberMoney';
import { PlanPicker } from '../components/PlanPicker';
import { describeChange, type AuditRow } from '../lib/audit';
import { useDirectory } from '../lib/directory';
import { ago, day, dayTime, isoDay, whatsapp } from '../lib/format';
import { setCoach, updateMember } from '../lib/members';
import { useQueue } from '../lib/queue';
import { go, href, useRoute } from '../lib/router';
import { Line } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Avatar, Empty, EndsBadge, Fact, Figures, Loading, PageHead, Tabs, useConfirm, useToast } from '../ui/kit';

const TABS = ['overview', 'plans', 'training', 'food', 'money', 'notes'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { overview: 'Overview', plans: 'Plans', training: 'Training', food: 'Food', money: 'Money', notes: 'Notes' };

export function Member() {
  const route = useRoute();
  const dir = useDirectory();
  const toast = useToast();
  const confirm = useConfirm();
  const m = route.id ? dir.byId.get(route.id) : undefined;
  const tab: Tab = TABS.includes(route.tab as Tab) ? (route.tab as Tab) : 'overview';

  if (!m) {
    return (
      <>
        <PageHead title="Member" />
        <section className="card">{dir.loading ? <Loading /> : <Empty icon="members" title="This account doesn't exist"><a className="btn ghost small" href={href('members')}>All members</a></Empty>}</section>
      </>
    );
  }
  const name = dir.nameOf(m.id);
  const email = dir.emails.get(m.id);
  const seen = dir.activity?.get(m.id)?.lastSeen;
  const wa = whatsapp(m.phone);

  async function sendCode() {
    const res = await adminOp({ action: 'resend_invite', user_id: m!.id });
    toast(res.error ?? `Sign-in code sent to ${res.email ?? name}`, res.error ? 'error' : 'ok');
  }

  async function remove() {
    const yes = await confirm({
      title: `Delete ${name}?`, action: 'Delete for good', danger: true,
      body: m!.role === 'coach' ? 'Their account goes, and their members are left without a coach. This can\'t be undone.' : 'Their account, logs, photos, reports and chats are erased, and a running subscription is cancelled. This can\'t be undone.',
    });
    if (!yes) return;
    const res = await adminOp({ action: 'delete_user', user_id: m!.id });
    if (res.error) return toast(res.error, 'error');
    toast(`${name} is deleted`);
    go('members');
    await dir.reload();
  }

  return (
    <>
      <div className="member-head">
        <a className="btn ghost square" href={href('members')} aria-label="Back to members"><Icon name="back" size={18} /></a>
        <Avatar p={m} size={54} />
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <h1>{name}</h1>
            {m.role !== 'client' && <span className="badge blue">{m.role === 'admin' ? 'Admin' : 'Coach'}</span>}
            <span className={`badge ${m.plan === 'free' ? 'dim' : 'blue'}`}>{PLAN_LABELS[m.plan]}</span>
            {m.plan_expires_at && <EndsBadge date={m.plan_expires_at} />}
          </div>
          <div className="muted" style={{ marginTop: 3, overflowWrap: 'anywhere' }}>{[email, m.phone, `Joined ${day(m.created_at)}`, dir.activity ? (seen ? `Last in the app: ${ago(seen).toLowerCase()}` : 'Never opened the app') : null].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="spacer" />
        <div className="row" style={{ gap: 8 }}>
          {wa && <a className="btn ghost" href={wa} target="_blank" rel="noreferrer"><Icon name="phone" size={16} />WhatsApp</a>}
          {email && <a className="btn ghost" href={`mailto:${email}`}><Icon name="mail" size={16} />Email</a>}
          {email && <button className="btn ghost" onClick={sendCode} title="Emails a new sign-in code. Also the fix for a forgotten password.">Send sign-in code</button>}
          {/* Deleting an admin here is one mis-click from locking yourself out. */}
          {m.role !== 'admin' && <button className="btn danger" onClick={remove}>Delete</button>}
        </div>
      </div>
      <Tabs value={tab} onChange={(t) => go('members', m.id, t === 'overview' ? null : t)} items={TABS.map((key) => ({ key, label: TAB_LABEL[key] }))} />
      {tab === 'overview' && <Overview m={m} />}
      {tab === 'plans' && <Plans m={m} name={name} />}
      {tab === 'training' && <><TrainingLog memberId={m.id} /><FormChecks memberId={m.id} /></>}
      {tab === 'food' && <FoodLog member={m} />}
      {tab === 'money' && <MemberMoney member={m} />}
      {tab === 'notes' && <Notes m={m} name={name} />}
    </>
  );
}

/* ---------- overview ---------- */

type Intake = {
  primary_goal: string | null; experience_level: string | null; training_days_per_week: number | null; dietary_preference: string | null;
  injuries: string | null; medical_conditions: string | null; notes: string | null; completed: boolean;
};

function Overview({ m }: { m: Profile }) {
  const dir = useDirectory();
  const act = dir.activity?.get(m.id);
  const [intake, setIntake] = useState<Intake | null | undefined>(undefined);
  const [weights, setWeights] = useState<{ at: number; value: number }[] | null>(null);
  const [latest, setLatest] = useState<{ bp: string | null; waist: number | null }>({ bp: null, waist: null });

  useEffect(() => {
    let gone = false;
    const last = (metric: string) => supabase.from('vitals_log').select('value').eq('user_id', m.id).eq('metric_type', metric).order('recorded_at', { ascending: false }).limit(1);
    Promise.all([
      supabase.from('intake_forms').select('*').eq('user_id', m.id).maybeSingle(),
      supabase.from('vitals_log').select('value, recorded_at').eq('user_id', m.id).eq('metric_type', 'weight_kg').order('recorded_at', { ascending: false }).limit(400),
      last('bp_systolic'),
      last('bp_diastolic'),
      supabase.from('body_measurements').select('waist_cm').eq('user_id', m.id).not('waist_cm', 'is', null).order('recorded_at', { ascending: false }).limit(1),
    ]).then(([i, w, sys, dia, waist]) => {
      if (gone) return;
      setIntake((i.data as Intake | null) ?? null);
      setWeights(((w.data as { value: number; recorded_at: string }[]) ?? []).map((r) => ({ at: new Date(r.recorded_at).getTime(), value: Math.round(Number(r.value) * 10) / 10 })).reverse());
      setLatest({ bp: sys.data?.[0] && dia.data?.[0] ? `${Number(sys.data[0].value)}/${Number(dia.data[0].value)}` : null, waist: waist.data?.[0]?.waist_cm != null ? Number(waist.data[0].waist_cm) : null });
    });
    return () => void (gone = true);
  }, [m.id]);

  const now = weights?.length ? weights[weights.length - 1].value : null;
  const start = m.start_weight_kg != null ? Number(m.start_weight_kg) : weights?.[0]?.value ?? null;
  const change = now != null && start != null ? Math.round((now - start) * 10) / 10 : null;
  const kg = (n: number | null) => (n == null ? 'Not set' : `${Math.round(Number(n) * 10) / 10} kg`);

  return (
    <>
      <Figures
        tight
        items={[
          { label: 'Weight', value: weights === null ? '…' : now == null ? 'Not logged' : kg(now), note: change ? `${change > 0 ? '+' : ''}${change} kg since ${kg(start)}` : undefined },
          { label: 'Goal weight', value: kg(m.target_weight_kg) },
          { label: 'Daily calories', value: m.daily_kcal_target ? m.daily_kcal_target.toLocaleString('en-IN') : 'Not set', note: m.daily_protein_target ? `${m.daily_protein_target} g protein` : undefined },
          ...(act ? [{ label: 'Active days', value: `${act.days28} of 28`, note: act.lastLogged ? `Last logged: ${ago(act.lastLogged).toLowerCase()}` : 'Nothing logged yet' }] : []),
          { label: 'Waist', value: latest.waist != null ? `${latest.waist} cm` : 'Not logged' },
          { label: 'Blood pressure', value: latest.bp ?? 'Not logged' },
        ]}
      />
      <div className="cols">
        <div>
          {weights && weights.length > 1 && (
            <section className="card">
              <h2>Weight</h2>
              <Line data={weights} read={(p) => <><b>{p.value} kg</b>, {day(new Date(p.at).toISOString())}</>} idle={<><b>{now} kg</b> on {day(new Date(weights[weights.length - 1].at).toISOString())}</>} />
            </section>
          )}
          <section className="card">
            <div className="card-head">
              <h2>Consultation form</h2>
              {intake && <span className={`badge ${intake.completed ? 'ok' : 'warn'}`}>{intake.completed ? 'Finished' : 'Started'}</span>}
            </div>
            {intake === undefined ? <Loading rows={3} /> : intake === null ? <p className="muted">Not filled in yet. They find it in the app's side menu.</p> : (
              <div className="detail-grid">
                <Fact label="Main goal" value={intake.primary_goal ?? 'Not given'} />
                <Fact label="Experience" value={intake.experience_level ?? 'Not given'} />
                <Fact label="Training days" value={intake.training_days_per_week != null ? `${intake.training_days_per_week} a week` : 'Not given'} />
                <Fact label="Diet" value={intake.dietary_preference ?? 'Not given'} />
                <Fact label="Injuries" value={intake.injuries || 'None'} />
                <Fact label="Medical" value={intake.medical_conditions || 'None'} />
                {intake.notes && <Fact label="Notes" value={intake.notes} />}
              </div>
            )}
          </section>
        </div>
        <div>
          <PlanAndCoach m={m} />
          <StepGoal m={m} />
        </div>
      </div>
    </>
  );
}

const STATUSES: { value: CoachLink['status']; label: string }[] = [{ value: 'lead', label: 'Lead' }, { value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }, { value: 'churned', label: 'Left' }];

/** Plan, end date and coach, saved together, so a slip of the mouse changes nothing. */
function PlanAndCoach({ m }: { m: Profile }) {
  const dir = useDirectory();
  const queue = useQueue();
  const toast = useToast();
  const link = dir.linkByClient.get(m.id);
  const saved = useMemo(() => ({ plan: m.plan, ends: m.plan_expires_at ?? '', coach: link?.coach_id ?? '', status: link?.status ?? ('active' as const) }), [m, link]);
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renews, setRenews] = useState(false);

  useEffect(() => setForm(saved), [saved]);
  useEffect(() => {
    let gone = false;
    supabase.from('play_subscriptions').select('state').eq('user_id', m.id).in('state', PLAY_RENEWS).limit(1).then(({ data }) => !gone && setRenews(!!data?.length));
    return () => void (gone = true);
  }, [m.id]);

  const changed = (Object.keys(saved) as (keyof typeof saved)[]).some((k) => form[k] !== saved[k]);
  function addMonths(n: number) {
    // From the end of what they already have, or from today.
    const from = (daysUntil(form.ends || null) ?? -1) > 0 ? new Date(`${form.ends}T00:00:00`) : new Date();
    const date = from.getDate();
    from.setMonth(from.getMonth() + n);
    if (from.getDate() !== date) from.setDate(0); // 31 January + 1 month is 28 February
    setForm((f) => ({ ...f, ends: isoDay(from) }));
  }

  async function save() {
    const ends = form.plan === 'free' ? null : form.ends || null;
    // The app takes a paid plan away the next time it opens if the date is past.
    if (form.plan !== 'free' && (daysUntil(ends) ?? 0) < 0) return setError('The end date has passed. Pick a later one, or clear it.');
    setBusy(true);
    setError(null);
    const steps: (() => Promise<string | null>)[] = [];
    if (form.plan !== saved.plan || ends !== (saved.ends || null)) steps.push(() => updateMember(m.id, { plan: form.plan, plan_expires_at: ends }));
    if (form.coach !== saved.coach) steps.push(() => setCoach(m.id, form.coach || null, link));
    if (form.coach && form.status !== saved.status) steps.push(async () => (await supabase.from('coach_clients').update({ status: form.status }).eq('client_id', m.id)).error?.message ?? null);
    for (const step of steps) {
      const e = await step();
      if (e) {
        setBusy(false);
        setError(e);
        return void dir.reload();
      }
    }
    await dir.reload();
    setBusy(false);
    toast('Saved');
    void queue.reload();
  }

  return (
    <section className="card">
      <h2>{m.role === 'client' ? 'Plan and coach' : 'Plan'}</h2>
      <div className="stack" style={{ gap: 13 }}>
        <label className="field">Plan
          <select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value as Profile['plan'] })}>{Object.entries(PLAN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        {form.plan !== 'free' && (
          <div>
            <label className="field">Ends on<input type="date" style={{ width: '100%' }} value={form.ends} onChange={(e) => setForm({ ...form, ends: e.target.value })} /></label>
            <div className="row" style={{ marginTop: 7, gap: 6 }}>
              <button type="button" className="chip" onClick={() => addMonths(1)}>Add 1 month</button>
              <button type="button" className="chip" onClick={() => addMonths(3)}>Add 3 months</button>
              {form.ends && <button type="button" className="chip" onClick={() => setForm({ ...form, ends: '' })}>No end</button>}
            </div>
          </div>
        )}
        {renews && <p className="note-box" style={{ margin: 0 }}>Google Play is charging for this plan. A change here doesn't change what Google charges.</p>}
        {m.role === 'client' && (
          <>
            <label className="field">Coach
              <select value={form.coach} onChange={(e) => setForm({ ...form, coach: e.target.value })}>
                <option value="">No coach</option>
                {dir.coaches.map((c) => <option key={c.id} value={c.id}>{dir.nameOf(c.id)}</option>)}
              </select>
            </label>
            {form.coach && (
              <label className="field">With the coach
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as CoachLink['status'] })}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
              </label>
            )}
          </>
        )}
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          <button className="btn grow" disabled={!changed || busy} onClick={save}>{busy ? 'Saving' : 'Save changes'}</button>
          {changed && !busy && <button className="btn ghost" onClick={() => (setForm(saved), setError(null))}>Undo</button>}
        </div>
      </div>
    </section>
  );
}

// The limits of coach_set_step_goal (0022/0056), repeated so a wrong number is
// caught before it is sent. The function is still the one that decides.
const STEPS = { min: 1000, max: 50000 };

/** Goes through the same function the coach app uses, never a direct update. */
function StepGoal({ m }: { m: Profile }) {
  const dir = useDirectory();
  const toast = useToast();
  const [input, setInput] = useState(m.daily_steps_target != null ? String(m.daily_steps_target) : '');
  const [busy, setBusy] = useState(false);

  async function save(steps: number | null) {
    if (steps != null && !(steps >= STEPS.min && steps <= STEPS.max)) return toast('Pick a goal from 1,000 to 50,000 steps', 'error');
    setBusy(true);
    const { error } = await supabase.rpc('coach_set_step_goal', { target_client: m.id, steps });
    setBusy(false);
    if (error) return toast(error.message, 'error');
    dir.patch(m.id, { daily_steps_target: steps });
    setInput(steps == null ? '' : String(steps));
    toast(steps == null ? 'Back to 10,000 steps' : 'Step goal saved');
  }

  return (
    <section className="card">
      <h2>Step goal</h2>
      <form className="row" onSubmit={(e) => (e.preventDefault(), void save(Number(input.replace(/\D/g, ''))))}>
        <input className="grow" inputMode="numeric" aria-label="Steps a day" placeholder="10000" value={input} onChange={(e) => setInput(e.target.value)} />
        <button className="btn ghost" disabled={busy || input === String(m.daily_steps_target ?? '')}>Save</button>
      </form>
      <p className="muted" style={{ marginTop: 8 }}>
        {m.daily_steps_target != null ? <>Now {m.daily_steps_target.toLocaleString('en-IN')} a day. <button className="linklike" disabled={busy} onClick={() => save(null)}>Use the usual 10,000</button></> : 'Not set, so the app uses 10,000.'}
      </p>
    </section>
  );
}

/* ---------- plans ---------- */

function Plans({ m, name }: { m: Profile; name: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const queue = useQueue();
  const [workouts, setWorkouts] = useState<WorkoutPlan[] | null>(null);
  const [diets, setDiets] = useState<DietPlan[] | null>(null);
  const [giving, setGiving] = useState<'workout' | 'diet' | null>(null);

  const load = useCallback(async () => {
    const [w, d] = await Promise.all([
      supabase.from('workout_plans').select('*').eq('client_id', m.id).order('created_at', { ascending: false }),
      supabase.from('diet_plans').select('*').eq('user_id', m.id).order('created_at', { ascending: false }),
    ]);
    if (w.error || d.error) toast((w.error ?? d.error)!.message, 'error');
    setWorkouts((w.data as WorkoutPlan[]) ?? []);
    setDiets((d.data as DietPlan[]) ?? []);
  }, [m.id, toast]);
  useEffect(() => void load(), [load]);

  async function remove(table: 'workout_plans' | 'diet_plans', p: { id: string; title: string }) {
    const body = table === 'workout_plans' ? 'The sets logged on it go with it.' : 'Meals already logged stay.';
    if (!(await confirm({ title: `Delete "${p.title}"?`, body, action: 'Delete plan', danger: true }))) return;
    const { error } = await supabase.from(table).delete().eq('id', p.id);
    if (error) return toast(error.message, 'error');
    toast('Plan deleted');
    void load();
  }

  async function follow(p: DietPlan) {
    // One active plan at a time: switching one on retires the others.
    if (!p.active) {
      const { error } = await supabase.from('diet_plans').update({ active: false }).eq('user_id', m.id).eq('active', true);
      if (error) return toast(error.message, 'error');
    }
    const { error } = await supabase.from('diet_plans').update({ active: !p.active }).eq('id', p.id);
    if (error) return toast(error.message, 'error');
    toast(p.active ? 'Plan stopped' : `${name} now follows "${p.title}"`);
    void load();
  }

  const by = (p: { coach_id?: string | null; created_by?: string | null }) => (p.coach_id || (p.created_by && p.created_by !== m.id) ? 'Coach or admin' : p.created_by === m.id ? 'Chosen by the member' : 'Admin or the member');

  return (
    <div className="cols-even">
      <section className="card">
        <div className="card-head"><h2>Workout plans</h2><div className="spacer" /><button className="btn small" onClick={() => setGiving('workout')}>Give a plan</button></div>
        {!workouts ? <Loading rows={3} /> : workouts.length === 0 ? <Empty icon="workouts" title="No workout plan yet" /> : (
          <table><tbody>
            {workouts.map((p) => (
              <tr key={p.id}>
                <td style={{ paddingLeft: 0 }}><strong>{p.title}</strong><div className="muted">From {day(p.starts_on)}. {p.coach_id ? 'By the coach' : 'By an admin or the member'}</div></td>
                <td className="r" style={{ paddingRight: 0 }}><button className="btn danger small" onClick={() => remove('workout_plans', p)}>Delete</button></td>
              </tr>
            ))}
          </tbody></table>
        )}
      </section>
      <section className="card">
        <div className="card-head"><h2>Diet plans</h2><div className="spacer" /><button className="btn small" onClick={() => setGiving('diet')}>Give a plan</button></div>
        {!diets ? <Loading rows={3} /> : diets.length === 0 ? <Empty icon="diets" title="No diet plan yet" /> : (
          <table><tbody>
            {diets.map((p) => (
              <tr key={p.id}>
                <td style={{ paddingLeft: 0 }}>
                  <strong>{p.title}</strong> {p.active && <span className="badge ok">Following</span>}
                  <div className="muted">{[p.daily_kcal ? `${p.daily_kcal.toLocaleString('en-IN')} kcal` : null, day(p.created_at), by(p)].filter(Boolean).join(', ')}</div>
                </td>
                <td style={{ paddingRight: 0 }}>
                  <div className="row-actions">
                    <button className="btn ghost small" onClick={() => follow(p)}>{p.active ? 'Stop' : 'Use this'}</button>
                    <button className="btn danger small" onClick={() => remove('diet_plans', p)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
      </section>
      {giving && <PlanPicker kind={giving} memberId={m.id} memberName={name} onClose={() => setGiving(null)} onDone={() => (setGiving(null), void load(), void queue.reload())} />}
    </div>
  );
}

/* ---------- notes ---------- */

type Note = { id: string; body: string; follow_up_on: string | null; done_at: string | null; created_by: string | null; created_at: string };
type CoachNote = { id: string; body: string; coach_id: string; created_at: string };

function Notes({ m, name }: { m: Profile; name: string }) {
  const dir = useDirectory();
  const queue = useQueue();
  const toast = useToast();
  const confirm = useConfirm();
  const [notes, setNotes] = useState<Note[] | null | 'missing'>(null);
  const [theirs, setTheirs] = useState<CoachNote[]>([]);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [body, setBody] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [n, c, a] = await Promise.all([
      supabase.from('admin_notes').select('id, body, follow_up_on, done_at, created_by, created_at').eq('user_id', m.id).order('created_at', { ascending: false }),
      supabase.from('coach_notes').select('id, body, coach_id, created_at').eq('client_id', m.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('admin_audit').select('id, admin_id, action, target, detail, created_at').eq('target', m.id).order('created_at', { ascending: false }).limit(20),
    ]);
    setNotes(n.error ? 'missing' : ((n.data as Note[]) ?? []));
    setTheirs((c.data as CoachNote[]) ?? []);
    setLog((a.data as AuditRow[]) ?? []);
  }, [m.id]);
  useEffect(() => void load(), [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('admin_notes').insert({ user_id: m.id, body: body.trim(), follow_up_on: due || null });
    setBusy(false);
    if (error) return toast(error.message, 'error');
    setBody('');
    setDue('');
    toast(due ? `Saved. It comes up on Today on ${day(due)}.` : 'Note saved');
    await load();
    void queue.reload();
  }
  async function done(n: Note) {
    const { error } = await supabase.from('admin_notes').update({ done_at: n.done_at ? null : new Date().toISOString() }).eq('id', n.id);
    if (error) return toast(error.message, 'error');
    await load();
    void queue.reload();
  }
  async function remove(n: Note) {
    if (!(await confirm({ title: 'Delete this note?', body: n.body, action: 'Delete note', danger: true }))) return;
    const { error } = await supabase.from('admin_notes').delete().eq('id', n.id);
    if (error) return toast(error.message, 'error');
    await load();
    void queue.reload();
  }

  return (
    <div className="cols">
      <section className="card">
        <div className="card-head"><h2>Notes</h2><span className="muted">Only admins see these</span></div>
        {notes === 'missing' ? <div className="note-box" style={{ margin: 0 }}>Paste migration 0114 to keep notes here.</div> : (
          <>
            <form onSubmit={add}>
              <textarea rows={3} maxLength={2000} aria-label={`Note about ${name}`} placeholder="What was agreed, what to ask next" value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="row" style={{ marginTop: 9 }}>
                <label className="row" style={{ gap: 8 }}><span className="muted">Remind me on</span><input type="date" min={isoDay()} value={due} onChange={(e) => setDue(e.target.value)} /></label>
                <div className="spacer" />
                <button className="btn" disabled={busy || !body.trim()}>{busy ? 'Saving' : 'Save note'}</button>
              </div>
            </form>
            {!notes ? <Loading rows={2} /> : (
              <ul className="notes" style={{ marginTop: 16 }}>
                {notes.map((n) => (
                  <li key={n.id} className={n.done_at ? 'done' : ''}>
                    <div className="body" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.body}</div>
                    <div className="row" style={{ marginTop: 6, gap: 8 }}>
                      <span className="muted">{dayTime(n.created_at)}</span>
                      {n.follow_up_on && !n.done_at && <span className={`badge ${n.follow_up_on < isoDay() ? 'bad' : n.follow_up_on === isoDay() ? 'warn' : 'dim'}`}>Follow up {day(n.follow_up_on)}</span>}
                      <div className="spacer" />
                      {n.follow_up_on && <button className="btn ghost small" onClick={() => done(n)}>{n.done_at ? 'Not done' : 'Done'}</button>}
                      <button className="btn ghost small" onClick={() => remove(n)}>Delete</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <div>
        <section className="card">
          <h2>Coach's notes</h2>
          {theirs.length === 0 ? <p className="muted">None.</p> : <ul className="notes">{theirs.map((n) => <li key={n.id}><div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.body}</div><div className="muted">{dir.nameOf(n.coach_id)}, {day(n.created_at)}</div></li>)}</ul>}
        </section>
        <section className="card">
          <h2>Changes by admins</h2>
          {log.length === 0 ? <p className="muted">None written down yet.</p> : <ul className="notes">{log.map((a) => <li key={a.id}><div>{describeChange(a, dir.nameOf)}</div><div className="muted">{dir.nameOf(a.admin_id)}, {dayTime(a.created_at)}</div></li>)}</ul>}
        </section>
      </div>
    </div>
  );
}
