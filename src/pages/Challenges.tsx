import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Challenge as BaseChallenge, ChallengeSubmission, ChallengeTask, TaskField, TaskFieldType } from '../types';
import { useDirectory } from '../lib/directory';
import { fetchAll } from '../lib/fetchAll';
import { count, day, dayTime, isoDay } from '../lib/format';
import { href } from '../lib/router';
import { Icon } from '../ui/Icon';
import { Empty, Fact, Loading, Modal, PageHead, useConfirm, useToast } from '../ui/kit';

type Challenge = BaseChallenge & { ends_on: string | null };
type Pulse = { joined: number; today: number };
const FIELD_LABEL: Record<TaskFieldType, string> = { text: 'Text', number: 'Number', image: 'Photo' };

export function Challenges() {
  const [rows, setRows] = useState<Challenge[] | null>(null);
  const [pulse, setPulse] = useState<Map<string, Pulse>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Challenge | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('challenges').select('*').order('created_at', { ascending: false });
    setError(e?.message ?? null);
    const list = (data as Challenge[]) ?? [];
    setRows(list);
    if (!list.length) return;
    const { data: p } = await supabase.rpc('challenge_pulse', { ids: list.map((c) => c.id), p_today: isoDay(new Date()) });
    setPulse(new Map(((p as { challenge_id: string; joined: number; checked_in_today: number }[]) ?? []).map((x) => [x.challenge_id, { joined: Number(x.joined), today: Number(x.checked_in_today) }])));
  }, []);
  useEffect(() => void load(), [load]);

  const today = isoDay(new Date());
  return (
    <>
      <PageHead title="Challenges" sub="Members join on Home and check in once a day"><button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New challenge</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The challenges didn't load: {error}</div>}
      <section className="card">
        {!rows ? <Loading /> : rows.length === 0 ? <Empty icon="challenges" title="No challenges yet">Add one and it shows up on every member's Home.</Empty> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Challenge</th><th>Goal</th><th className="r">Days</th><th>Ends</th><th className="r">Joined</th><th className="r">Checked in today</th><th /></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td><div className="person"><span style={{ width: 10, height: 34, borderRadius: 5, background: c.accent, flex: 'none' }} /><div><button className="linklike" onClick={() => setOpen(c.id)}>{c.title}</button><div className="muted">{c.subtitle}</div></div></div></td>
                  <td className="muted">{c.goal_label}</td><td className="r num">{c.duration_days}</td>
                  <td>{!c.ends_on ? <span className="muted">Stays open</span> : c.ends_on < today ? <span className="badge dim">Ended {day(c.ends_on)}</span> : day(c.ends_on)}</td>
                  <td className="r num">{pulse.get(c.id)?.joined ?? ''}</td><td className="r num">{pulse.get(c.id)?.today ?? ''}</td>
                  <td><div className="row-actions"><button className="btn ghost small" onClick={() => setOpen(c.id)}>Tasks</button><button className="btn ghost small" onClick={() => setEditing(c)}>Edit</button></div></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {editing && <Editor challenge={editing === 'new' ? null : editing} joined={editing === 'new' ? 0 : pulse.get(editing.id)?.joined ?? 0} onClose={() => setEditing(null)} onSaved={(id) => (setEditing(null), void load(), id && setOpen(id))} />}
      {open && rows?.some((c) => c.id === open) && <Tasks challenge={rows.find((c) => c.id === open)!} onClose={() => setOpen(null)} />}
    </>
  );
}

function Editor({ challenge: c, joined, onClose, onSaved }: { challenge: Challenge | null; joined: number; onClose: () => void; onSaved: (newId?: string) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState({ title: c?.title ?? '', subtitle: c?.subtitle ?? '', goal: c?.goal_label ?? '', days: String(c?.duration_days ?? 7), ends: c?.ends_on ?? '', accent: c?.accent ?? '#2e5cf6' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const days = Number(f.days);
    if (!f.title.trim() || !f.goal.trim()) return setError('Give it a name and a goal');
    if (!Number.isInteger(days) || days < 1 || days > 365) return setError('The number of days should be from 1 to 365');
    setBusy(true);
    const row = { title: f.title.trim(), subtitle: f.subtitle.trim() || null, goal_label: f.goal.trim(), duration_days: days, ends_on: f.ends || null, accent: f.accent };
    const { data, error: e2 } = c ? await supabase.from('challenges').update(row).eq('id', c.id).select('id').single() : await supabase.from('challenges').insert(row).select('id').single();
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(c ? 'Challenge saved' : 'Challenge added. Now give it a task, if it needs one.');
    onSaved(c ? undefined : (data!.id as string));
  }
  async function remove() {
    if (!c || !(await confirm({ title: `Delete "${c.title}"?`, body: `Its tasks, check-ins and everything members sent are deleted too.${joined ? ` ${count(joined, 'member')} joined it.` : ''}`, action: 'Delete challenge', danger: true }))) return;
    const { error: e } = await supabase.from('challenges').delete().eq('id', c.id);
    if (e) return setError(e.message);
    toast('Challenge deleted');
    onSaved();
  }

  return (
    <Modal title={c ? 'Edit challenge' : 'New challenge'} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <label className="field">Name<input value={f.title} placeholder="July step challenge" onChange={(e) => put({ title: e.target.value })} /></label>
        <label className="field">Goal<input value={f.goal} placeholder="Walk 150 km" onChange={(e) => put({ goal: e.target.value })} /></label>
        <label className="field">Second line (optional)<input value={f.subtitle} onChange={(e) => put({ subtitle: e.target.value })} /></label>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field" style={{ width: 130 }}>Days it takes<input inputMode="numeric" value={f.days} onChange={(e) => put({ days: e.target.value })} /></label>
          <label className="field">Last day (optional)<input type="date" value={f.ends} onChange={(e) => put({ ends: e.target.value })} /></label>
          <label className="field">Colour<input type="color" style={{ width: 52 }} value={f.accent} onChange={(e) => put({ accent: e.target.value })} /></label>
        </div>
        <p className="muted">Each member's days count from the day they join. After the last day nobody can check in.</p>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {c && <button type="button" className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Saving' : c ? 'Save challenge' : 'Add challenge'}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- tasks and what members sent ---------- */

type DraftField = { label: string; type: TaskFieldType; required: boolean };
const newField = (required = true): DraftField => ({ label: '', type: 'text', required });

/** Every answer is stored under its field's key, so no two keys may be the same. */
function withKeys(fields: DraftField[]): TaskField[] {
  const used = new Set<string>();
  return fields.filter((f) => f.label.trim()).map((f, i) => {
    const base = f.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || `field_${i + 1}`;
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
    used.add(key);
    return { key, label: f.label.trim(), type: f.type, required: f.required };
  });
}

function Tasks({ challenge, onClose }: { challenge: Challenge; onClose: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [tasks, setTasks] = useState<ChallengeTask[] | null>(null);
  const [sent, setSent] = useState<Map<string, number>>(new Map());
  const [view, setView] = useState<ChallengeTask | 'new' | null>(null);
  const [f, setF] = useState({ title: '', description: '', fields: [newField()] });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      supabase.from('challenge_tasks').select('*').eq('challenge_id', challenge.id).order('order_index'),
      fetchAll<{ task_id: string }>((a, b) => supabase.from('challenge_submissions').select('task_id').eq('challenge_id', challenge.id).order('id').range(a, b)).catch(() => []),
    ]);
    if (t.error) setError(t.error.message);
    const n = new Map<string, number>();
    s.forEach((r) => n.set(r.task_id, (n.get(r.task_id) ?? 0) + 1));
    setSent(n);
    setTasks((t.data as ChallengeTask[]) ?? []);
  }, [challenge.id]);
  useEffect(() => void load(), [load]);

  const putField = (i: number, p: Partial<DraftField>) => setF({ ...f, fields: f.fields.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const fields = withKeys(f.fields);
    if (!f.title.trim()) return setError('Give the task a name');
    if (!fields.length) return setError('Add at least one thing to send in');
    const { error: e2 } = await supabase.from('challenge_tasks').insert({ challenge_id: challenge.id, title: f.title.trim(), description: f.description.trim() || null, order_index: Math.max(-1, ...(tasks ?? []).map((t) => t.order_index)) + 1, fields });
    if (e2) return setError(e2.message);
    toast('Task added');
    setF({ title: '', description: '', fields: [newField()] });
    setError(null);
    setView(null);
    await load();
  }
  async function remove(t: ChallengeTask) {
    if (!(await confirm({ title: `Delete the task "${t.title}"?`, body: sent.get(t.id) ? `The ${count(sent.get(t.id)!, 'answer')} members sent for it are deleted too.` : undefined, action: 'Delete task', danger: true }))) return;
    const { error: e } = await supabase.from('challenge_tasks').delete().eq('id', t.id);
    if (e) return toast(e.message, 'error');
    toast('Task deleted');
    await load();
  }

  if (view && view !== 'new') return <Answers task={view} onClose={() => setView(null)} />;
  if (view === 'new')
    return (
      <Modal title="New task" onClose={() => setView(null)}>
        <form className="stack" style={{ gap: 14 }} onSubmit={add}>
          <label className="field">What members do<input value={f.title} placeholder="Log today's steps" onChange={(e) => (setF({ ...f, title: e.target.value }), setError(null))} /></label>
          <label className="field">How to do it (optional)<textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          <div>
            <h3 style={{ margin: '4px 0' }}>What they send in</h3>
            {f.fields.map((x, i) => (
              <div className="row" key={i} style={{ marginTop: 8 }}>
                <input className="grow" aria-label={`Question ${i + 1}`} placeholder="Steps walked" value={x.label} onChange={(e) => putField(i, { label: e.target.value })} />
                <select className="inline" aria-label="Kind of answer" value={x.type} onChange={(e) => putField(i, { type: e.target.value as TaskFieldType })}>{Object.entries(FIELD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <label><input type="checkbox" checked={x.required} onChange={(e) => putField(i, { required: e.target.checked })} />Needed</label>
                <button type="button" className="btn danger small" aria-label={`Remove question ${i + 1}`} onClick={() => setF({ ...f, fields: f.fields.filter((_, j) => j !== i) })}><Icon name="close" size={14} /></button>
              </div>
            ))}
            <button type="button" className="btn ghost small" style={{ marginTop: 10 }} onClick={() => setF({ ...f, fields: [...f.fields, newField(false)] })}><Icon name="plus" size={14} />Add another</button>
          </div>
          {error && <div className="error-box" role="alert">{error}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost" onClick={() => setView(null)}>Cancel</button><button className="btn">Add task</button></div>
        </form>
      </Modal>
    );
  return (
    <Modal title={challenge.title} onClose={onClose}>
      {error && <div className="error-box" role="alert">{error}</div>}
      {!tasks ? <Loading rows={3} /> : tasks.length === 0 ? <Empty icon="challenges" title="No tasks">Members can still check in each day. Add a task if they should send something in.</Empty> : (
        <table><tbody>
          {tasks.map((t) => (
            <tr key={t.id}>
              <td style={{ paddingLeft: 0 }}><strong>{t.title}</strong><div className="muted">{t.fields.map((x) => `${x.label} (${FIELD_LABEL[x.type].toLowerCase()})`).join(', ')}</div></td>
              <td style={{ paddingRight: 0 }}><div className="row-actions"><button className="btn ghost small" disabled={!sent.get(t.id)} onClick={() => setView(t)}>{sent.get(t.id) ? count(sent.get(t.id)!, 'answer') : 'No answers'}</button><button className="btn danger small" onClick={() => remove(t)}>Delete</button></div></td>
            </tr>
          ))}
        </tbody></table>
      )}
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}><button className="btn" onClick={() => (setError(null), setView('new'))}><Icon name="plus" size={16} />New task</button></div>
    </Modal>
  );
}

function Answers({ task, onClose }: { task: ChallengeTask; onClose: () => void }) {
  const dir = useDirectory();
  const [rows, setRows] = useState<ChallengeSubmission[] | null>(null);
  const [pictures, setPictures] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error: e } = await supabase.from('challenge_submissions').select('*').eq('task_id', task.id).order('created_at', { ascending: false }).limit(200);
      if (e) setError(e.message);
      const list = (data as ChallengeSubmission[]) ?? [];
      setRows(list);
      const keys = task.fields.filter((f) => f.type === 'image').map((f) => f.key);
      const paths = list.flatMap((r) => keys.map((k) => r.values[k])).filter((v): v is string => typeof v === 'string' && !!v);
      if (!paths.length) return;
      const { data: signed } = await supabase.storage.from('submissions').createSignedUrls(paths, 3600);
      setPictures(new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as [string, string]] : []))));
    })();
  }, [task]);

  return (
    <Modal title={`Answers to "${task.title}"`} onClose={onClose}>
      {error && <div className="error-box">{error}</div>}
      {!rows ? <Loading /> : rows.length === 0 ? <Empty title="Nobody has answered yet" /> : rows.map((r) => (
        <div key={r.id} className="meal-block">
          <div className="row"><a href={href('members', r.user_id)}><strong>{dir.nameOf(r.user_id)}</strong></a><div className="spacer" /><span className="muted">{dayTime(r.created_at)}</span></div>
          <div className="detail-grid" style={{ marginTop: 8 }}>
            {task.fields.map((f) => {
              const v = r.values[f.key];
              const url = f.type === 'image' && typeof v === 'string' ? pictures.get(v) : undefined;
              return <Fact key={f.key} label={f.label} value={url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={f.label} style={{ maxWidth: 160, borderRadius: 10, marginTop: 4 }} /></a> : f.type === 'image' ? 'No photo' : v != null && v !== '' ? String(v) : 'Left empty'} />;
            })}
          </div>
        </div>
      ))}
    </Modal>
  );
}
