import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { Exercise, PROGRAMME_GOAL_LABELS, ProgrammeGoal, WorkoutTemplate, WorkoutTemplateExercise, formatRir } from '../types';
import { AssignMembers } from '../components/AssignMembers';
import { fetchAll } from '../lib/fetchAll';
import { count } from '../lib/format';
import { assignWorkout } from '../lib/members';
import { Icon } from '../ui/Icon';
import { Empty, Loading, Modal, PageHead, Switch, useConfirm, useToast } from '../ui/kit';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const LEVELS = { novice: 'Novice', intermediate: 'Intermediate', advanced: 'Advanced' } as const;
type Row = WorkoutTemplate & { exercise_count: number };
type PlanExercise = WorkoutTemplateExercise & { exercise: { name: string; muscle_group: string } | null };
type Kind = '' | 'week' | 'session' | 'member' | 'hidden';

const byDay = (a: { day_of_week: number | null; order_index: number }, b: { day_of_week: number | null; order_index: number }) =>
  (a.day_of_week == null ? -1 : WEEK.indexOf(a.day_of_week)) - (b.day_of_week == null ? -1 : WEEK.indexOf(b.day_of_week)) || a.order_index - b.order_index;

async function readExercises(templateId: string): Promise<PlanExercise[]> {
  const { data, error } = await supabase.from('workout_plan_template_exercises').select('*, exercise:exercises(name, muscle_group)').eq('template_id', templateId);
  if (error) throw new Error(error.message);
  return ((data as unknown as PlanExercise[]) ?? []).sort(byDay);
}

export function WorkoutPlans() {
  const toast = useToast();
  const [templates, setTemplates] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [goal, setGoal] = useState('');
  const [kind, setKind] = useState<Kind>('');
  const [open, setOpen] = useState<{ id: string; rows: PlanExercise[] | null } | null>(null);
  const [giving, setGiving] = useState<Row | null>(null);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);

  const load = useCallback(async () => {
    // One request with a count inside, rather than one per plan.
    const { data, error: e } = await supabase.from('workout_plan_templates').select('*, workout_plan_template_exercises(count)').order('title');
    setError(e?.message ?? null);
    setTemplates(((data as (WorkoutTemplate & { workout_plan_template_exercises: { count: number }[] })[]) ?? []).map(({ workout_plan_template_exercises: c, ...t }) => ({ ...t, exercise_count: c?.[0]?.count ?? 0 })));
  }, []);
  useEffect(() => void load(), [load]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const single = (t: Row) => t.title.startsWith('Ultimate ');
    return (templates ?? []).filter((t) =>
      words.every((w) => `${t.title} ${t.description ?? ''}`.toLowerCase().includes(w)) && (!level || t.level === level) && (!goal || t.goal === goal) &&
      (kind === 'session' ? single(t) : kind === 'week' ? !single(t) : kind === 'member' ? t.member_visible : kind === 'hidden' ? !t.member_visible : true)
    );
  }, [templates, q, level, goal, kind]);

  async function show(t: Row) {
    if (open?.id === t.id) return setOpen(null);
    setOpen({ id: t.id, rows: null });
    try {
      const rows = await readExercises(t.id);
      setOpen((o) => (o?.id === t.id ? { id: t.id, rows } : o));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }
  // Members read only member_visible plans, which the database enforces.
  async function publish(t: Row, on: boolean) {
    const { error: e } = await supabase.from('workout_plan_templates').update({ member_visible: on }).eq('id', t.id);
    if (e) return toast(e.message, 'error');
    setTemplates((all) => all?.map((x) => (x.id === t.id ? { ...x, member_visible: on } : x)) ?? null);
    toast(on ? `Members can start "${t.title}" themselves now` : `"${t.title}" is hidden from members`);
  }

  return (
    <>
      <PageHead title="Workout plans" sub="Give a plan from here, or open a member to see and change theirs"><button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New plan</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The plans didn't load: {error}</div>}
      <section className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input type="search" className="grow" aria-label="Search plans" placeholder="Search: PHUL, fat loss, home" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="inline" aria-label="Goal" value={goal} onChange={(e) => setGoal(e.target.value)}><option value="">All goals</option>{(Object.keys(PROGRAMME_GOAL_LABELS) as ProgrammeGoal[]).map((g) => <option key={g} value={g}>{PROGRAMME_GOAL_LABELS[g]}</option>)}</select>
          <select className="inline" aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All levels</option>{Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="inline" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}><option value="">All kinds</option><option value="week">Weekly plans</option><option value="session">Single sessions</option><option value="member">Members can start</option><option value="hidden">Admins only</option></select>
          <span className="muted">{count(list.length, 'plan')}</span>
        </div>
        {!templates ? <Loading rows={8} /> : list.length === 0 ? <Empty icon="workouts" title={templates.length ? 'No plan matches' : 'No plans yet'} /> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Plan</th><th>Goal</th><th>Level</th><th className="r">Days</th><th className="r">Exercises</th><th>Members can start it</th><th /></tr></thead>
            <tbody>
              {list.map((t) => (
                <Fragment key={t.id}>
                  <tr>
                    <td><button className="linklike" aria-expanded={open?.id === t.id} onClick={() => show(t)}>{t.title}</button></td>
                    <td className="muted">{t.goal ? PROGRAMME_GOAL_LABELS[t.goal] : ''}</td><td className="muted">{t.level ? LEVELS[t.level] : ''}</td><td className="r num">{t.days_per_week}</td><td className="r num">{t.exercise_count}</td>
                    <td><Switch label={`Members can start ${t.title}`} on={t.member_visible} onChange={(on) => publish(t, on)} /></td>
                    <td><div className="row-actions"><button className="btn small" onClick={() => setGiving(t)}>Give</button><button className="btn ghost small" onClick={() => setEditing(t)}>Edit</button></div></td>
                  </tr>
                  {open?.id === t.id && (
                    <tr><td colSpan={7} className="opened">
                      {t.description && <p style={{ maxWidth: '72ch', marginBottom: 10 }}>{t.description}</p>}
                      {!open.rows ? <Loading rows={3} /> : open.rows.map((e, i) => (
                        <Fragment key={e.id}>
                          {e.day_of_week != null && (i === 0 || open.rows![i - 1].day_of_week !== e.day_of_week) && <h3 style={{ margin: i ? '12px 0 4px' : '0 0 4px' }}>{DAY_NAMES[e.day_of_week]}</h3>}
                          <div style={{ padding: '2px 0' }}><strong>{e.exercise?.name ?? 'Deleted exercise'}</strong> <span className="muted num">{e.sets} × {e.reps}{weightText(e)}{formatRir(e.rir_low, e.rir_high) ? `, ${formatRir(e.rir_low, e.rir_high)}` : ''}{e.rest_seconds ? `, rest ${e.rest_seconds} s` : ''}</span>{e.notes && <span className="muted">. {e.notes}</span>}</div>
                        </Fragment>
                      ))}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {giving && <AssignMembers title={giving.title} assign={(ids) => assignWorkout(giving, ids)} onClose={() => setGiving(null)} />}
      {editing && <PlanEditor plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), setOpen(null), void load())} />}
    </>
  );
}

function weightText(e: WorkoutTemplateExercise): string {
  if (e.set_weights_kg?.length) return ` at ${e.set_weights_kg.map((w) => w ?? '?').join(', ')} kg`;
  return e.target_weight_kg != null ? ` at ${Number(e.target_weight_kg)} kg` : '';
}

/* ---------- editor ---------- */

type Draft = { key: number; exercise: string; day: string; sets: string; reps: string; rirLow: string; rirHigh: string; rest: string; weight: string; notes: string; tut: number | null; was?: { id: string; name: string } };
let nextKey = 1;
const blank = (day: string): Draft => ({ key: nextKey++, exercise: '', day, sets: '3', reps: '8-12', rirLow: '', rirHigh: '', rest: '90', weight: '', notes: '', tut: 40 });

function PlanEditor({ plan, onClose, onSaved }: { plan: Row | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState({ title: plan?.title ?? '', description: plan?.description ?? '', level: plan?.level ?? '', goal: plan?.goal ?? '' });
  const [rows, setRows] = useState<Draft[] | null>(plan ? null : [blank('1')]);
  const [names, setNames] = useState<Map<string, string>>(new Map()); // lower-case name -> id
  const [labels, setLabels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const all = await fetchAll<Pick<Exercise, 'id' | 'name'>>((a, b) => supabase.from('exercises').select('id, name').is('created_by', null).order('name').order('id').range(a, b));
      const map = new Map(all.map((e) => [e.name.toLowerCase(), e.id]));
      if (plan) {
        const old = await readExercises(plan.id);
        const text = (v: number | null) => (v == null ? '' : String(Number(v)));
        setRows(old.map((r) => ({
          key: nextKey++, exercise: r.exercise?.name ?? '', day: r.day_of_week == null ? '' : String(r.day_of_week), sets: String(r.sets), reps: r.reps, rirLow: text(r.rir_low), rirHigh: text(r.rir_high), rest: text(r.rest_seconds),
          weight: r.set_weights_kg?.length ? r.set_weights_kg.map((w) => w ?? '').join('/') : text(r.target_weight_kg), notes: r.notes ?? '', tut: r.time_under_tension_sec, was: { id: r.exercise_id, name: r.exercise?.name ?? '' },
        })));
      }
      setNames(map);
      setLabels(all.map((e) => e.name));
    })().catch((e: Error) => setError(e.message));
  }, [plan]);

  // An exercise nobody changed keeps its own id, even when it isn't in the shared library or shares a name with one that is.
  const idOf = (r: Draft) => (r.was && r.was.name && r.was.name === r.exercise.trim() ? r.was.id : names.get(r.exercise.trim().toLowerCase()));
  const put = (key: number, p: Partial<Draft>) => (setRows((all) => all?.map((r) => (r.key === key ? { ...r, ...p } : r)) ?? null), setError(null));
  function move(i: number, by: -1 | 1) {
    setRows((all) => {
      if (!all || !all[i + by]) return all;
      const next = [...all];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  }

  async function save() {
    const used = (rows ?? []).filter((r) => r.exercise.trim());
    if (!f.title.trim()) return setError('Give the plan a name');
    if ((rows ?? []).some((r) => r.was && !r.exercise.trim())) return setError('One row has no exercise. Pick one, or remove the row.');
    if (used.length === 0) return setError('Add at least one exercise');
    const place = new Map<string, number>();
    const out: Record<string, unknown>[] = [];
    for (const r of used) {
      const id = idOf(r);
      if (!id) return setError(`"${r.exercise}" isn't in the exercise library. Pick one from the list.`);
      const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : null);
      const sets = whole(r.sets);
      if (!sets || sets > 20) return setError(`${r.exercise}: the number of sets should be from 1 to 20`);
      if (!r.reps.trim()) return setError(`${r.exercise}: enter the reps, like 8-12`);
      const [low, high] = [whole(r.rirLow), whole(r.rirHigh)];
      if ((r.rirLow.trim() && (low == null || low > 10)) || (r.rirHigh.trim() && (high == null || high > 10)) || (high != null && (low == null || high < low))) return setError(`${r.exercise}: reps in reserve go from low to high, like 1 and 2`);
      // "40" is one weight for every set, "40/50/60" is one for each.
      const kilos = r.weight.split('/').map((w) => (w.trim() === '' ? null : Number(w)));
      if (kilos.some((w) => w != null && !(w >= 0 && w < 1000))) return setError(`${r.exercise}: write the weight as 40, or as 40/50/60 for each set`);
      if (kilos.length > 1 && kilos.length !== sets) return setError(`${r.exercise}: ${kilos.length} weights for ${sets} sets`);
      const n = place.get(r.day) ?? 0;
      place.set(r.day, n + 1);
      out.push({
        exercise_id: id, day_of_week: r.day === '' ? null : Number(r.day), sets, reps: r.reps.trim(), rir_low: low, rir_high: high === low ? null : high, rest_seconds: whole(r.rest), time_under_tension_sec: r.tut,
        target_weight_kg: kilos.find((w) => w != null) ?? null, set_weights_kg: kilos.length > 1 ? kilos : null, notes: r.notes.trim() || null, order_index: n,
      });
    }
    const days = new Set(used.map((r) => r.day).filter(Boolean)).size;
    if (days > 0 && used.some((r) => r.day === '')) return setError('Give every exercise a day, or none of them');

    setBusy(true);
    const head = { title: f.title.trim(), description: f.description.trim() || null, level: f.level || null, goal: f.goal || null, days_per_week: days || 1 };
    const fail = (m: string) => (setBusy(false), setError(m));
    let id = plan?.id;
    let old: string[] = [];
    if (id) {
      const { data, error: e } = await supabase.from('workout_plan_template_exercises').select('id').eq('template_id', id);
      if (e) return fail(e.message);
      old = (data ?? []).map((r) => r.id as string);
    } else {
      const { data, error: e } = await supabase.from('workout_plan_templates').insert(head).select('id').single();
      if (e || !data) return fail(e?.message ?? 'The plan was not saved');
      id = data.id as string;
    }
    // The new rows go in before the old ones go out, so a failure never leaves an empty plan.
    const { error: rowError } = await supabase.from('workout_plan_template_exercises').insert(out.map((r) => ({ ...r, template_id: id })));
    if (rowError) {
      if (!plan) await supabase.from('workout_plan_templates').delete().eq('id', id);
      return fail(rowError.message);
    }
    if (plan) {
      const { error: e1 } = old.length ? await supabase.from('workout_plan_template_exercises').delete().in('id', old) : { error: null };
      const { error: e2 } = await supabase.from('workout_plan_templates').update(head).eq('id', id);
      if (e1 || e2) return fail((e1 ?? e2)!.message);
    }
    setBusy(false);
    toast(plan ? 'Plan saved. Members who already have it keep their copy.' : `"${head.title}" is in the library`);
    onSaved();
  }

  async function remove() {
    if (!plan || !(await confirm({ title: `Delete "${plan.title}"?`, body: 'Members who already have it keep their copy.', action: 'Delete plan', danger: true }))) return;
    const { error: e } = await supabase.from('workout_plan_templates').delete().eq('id', plan.id);
    if (e) return setError(e.message);
    toast('Plan deleted');
    onSaved();
  }

  return (
    <Modal title={plan ? 'Edit plan' : 'New workout plan'} onClose={onClose} className="wide">
      <div className="stack" style={{ gap: 13 }}>
        <div className="row">
          <label className="field" style={{ flex: 3, minWidth: 220 }}>Name<input value={f.title} onChange={(e) => (setF({ ...f, title: e.target.value }), setError(null))} /></label>
          <label className="field grow">Goal<select value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value as '' })}><option value="">Not set</option>{Object.entries(PROGRAMME_GOAL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field grow">Level<select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as '' })}><option value="">Not set</option>{Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <label className="field">What it is (members read this)<textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <datalist id="plan-exercises">{labels.map((n) => <option key={n} value={n} />)}</datalist>
        {!rows ? <Loading rows={4} /> : (
          <div className="table-scroll" style={{ margin: 0, padding: 0 }}>
            <table className="edit-table">
              <thead><tr><th>Day</th><th>Exercise</th><th>Sets</th><th>Reps</th><th title="Reps left in the tank, from and to">RIR</th><th>Rest (s)</th><th title="One weight, or one per set: 40/50/60">Weight (kg)</th><th>Note</th><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <td><select aria-label="Day" value={r.day} onChange={(e) => put(r.key, { day: e.target.value })} style={{ width: 118 }}><option value="">No day</option>{WEEK.map((d) => <option key={d} value={d}>{DAY_NAMES[d]}</option>)}</select></td>
                    <td><input aria-label="Exercise" list="plan-exercises" value={r.exercise} onChange={(e) => put(r.key, { exercise: e.target.value })} style={{ width: 215, ...(r.exercise && names.size && !idOf(r) ? { borderColor: 'var(--red)' } : {}) }} /></td>
                    <td><input aria-label="Sets" inputMode="numeric" value={r.sets} onChange={(e) => put(r.key, { sets: e.target.value })} style={{ width: 46 }} /></td>
                    <td><input aria-label="Reps" value={r.reps} onChange={(e) => put(r.key, { reps: e.target.value })} style={{ width: 74 }} /></td>
                    <td style={{ whiteSpace: 'nowrap' }}><input aria-label="Reps in reserve, from" inputMode="numeric" value={r.rirLow} onChange={(e) => put(r.key, { rirLow: e.target.value })} style={{ width: 38 }} /> <input aria-label="Reps in reserve, to" inputMode="numeric" value={r.rirHigh} onChange={(e) => put(r.key, { rirHigh: e.target.value })} style={{ width: 38 }} /></td>
                    <td><input aria-label="Rest in seconds" inputMode="numeric" value={r.rest} onChange={(e) => put(r.key, { rest: e.target.value })} style={{ width: 56 }} /></td>
                    <td><input aria-label="Weight" value={r.weight} onChange={(e) => put(r.key, { weight: e.target.value })} style={{ width: 92 }} /></td>
                    <td><input aria-label="Note" value={r.notes} onChange={(e) => put(r.key, { notes: e.target.value })} style={{ width: 130 }} /></td>
                    <td><div className="row-actions">
                      <button className="btn ghost small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                      <button className="btn ghost small" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>↓</button>
                      <button className="btn danger small" aria-label={`Remove ${r.exercise || 'row'}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Icon name="close" size={14} /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div><button className="btn ghost small" disabled={!rows} onClick={() => setRows((all) => [...(all ?? []), blank(all?.[all.length - 1]?.day ?? '1')])}><Icon name="plus" size={14} />Add exercise</button></div>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {plan && <button className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !rows} onClick={save}>{busy ? 'Saving' : 'Save plan'}</button>
        </div>
      </div>
    </Modal>
  );
}
