import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { Exercise, youtubeIdFrom } from '../types';
import { Upload } from '../components/Upload';
import { fetchAll } from '../lib/fetchAll';
import { count } from '../lib/format';
import { Chips, Empty, Loading, Modal, PageHead, useConfirm, useToast } from '../ui/kit';

type Row = Exercise & {
  category: 'strength' | 'cardio' | 'stretch' | null; instructions: string | null; created_by: string | null; slug: string | null;
  thumbnail_url: string | null; gif_url_female: string | null; thumbnail_url_female: string | null;
};
type Kind = 'all' | 'strength' | 'cardio' | 'stretch' | 'no_demo' | 'own';
const PAGE = 48;
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const COLS = 'id, name, muscle_group, is_compound, equipment, difficulty, video_url, gif_url, category, instructions, created_by, slug, thumbnail_url, gif_url_female, thumbnail_url_female';

export function Exercises() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [group, setGroup] = useState('');
  const [gear, setGear] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Row | 'new' | null>(null);

  const load = useCallback(() => fetchAll<Row>((a, b) => supabase.from('exercises').select(COLS).order('name').order('id').range(a, b)).then((r) => (setRows(r), setError(null)), (e: Error) => setError(e.message)), []);
  useEffect(() => void load(), [load]);

  const fits = (e: Row, k: Kind) => (k === 'all' ? true : k === 'no_demo' ? !e.gif_url && !e.gif_url_female : k === 'own' ? !e.slug : (e.category ?? 'strength') === k);
  const groups = useMemo(() => [...new Set((rows ?? []).map((r) => r.muscle_group))].sort(), [rows]);
  const gears = useMemo(() => [...new Set((rows ?? []).map((r) => r.equipment).filter((x): x is string => !!x))].sort(), [rows]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (rows ?? []).filter((e) => fits(e, kind) && (!group || e.muscle_group === group) && (!gear || e.equipment === gear) && words.every((w) => `${e.name} ${e.muscle_group} ${e.equipment ?? ''}`.toLowerCase().includes(w)));

  return (
    <>
      <PageHead title="Exercises" sub="The exercise library in both apps"><button className="btn" onClick={() => setOpen('new')}>Add exercise</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The exercises didn't load: {error}</div>}
      <div className="row" style={{ marginBottom: 12 }}>
        <input className="grow" type="search" aria-label="Search exercises" placeholder="Search: squat, chest, kettlebell" style={{ maxWidth: 380 }} value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} />
        <select className="inline" aria-label="Muscle group" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">All muscles</option>{groups.map((g) => <option key={g}>{g}</option>)}</select>
        <select className="inline" aria-label="Equipment" value={gear} onChange={(e) => setGear(e.target.value)}><option value="">All equipment</option>{gears.map((g) => <option key={g}>{g}</option>)}</select>
      </div>
      <div style={{ marginBottom: 16 }}>
        <Chips value={kind} onChange={(k) => (setKind(k), setShown(PAGE))} items={([['all', 'All'], ['strength', 'Strength'], ['cardio', 'Cardio'], ['stretch', 'Stretch'], ['no_demo', 'No demo'], ['own', 'Added by hand']] as [Kind, string][]).map(([key, label]) => ({ key, label, count: rows ? rows.filter((r) => fits(r, key)).length : undefined }))} />
      </div>
      {!rows ? <section className="card"><Loading rows={8} /></section> : list.length === 0 ? <section className="card"><Empty icon="exercises" title="No exercise matches" /></section> : (
        <>
          <div className="pics">
            {list.slice(0, shown).map((e) => {
              const still = e.thumbnail_url ?? e.thumbnail_url_female ?? e.gif_url ?? e.gif_url_female;
              return (
                <button key={e.id} className="pic" onClick={() => setOpen(e)}>
                  <span className="plate">{still ? <img src={still} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} /> : 'No demo'}</span>
                  <span className="words"><b>{e.name}</b><span className="muted">{[e.muscle_group, e.equipment].filter(Boolean).join(', ')}</span></span>
                </button>
              );
            })}
          </div>
          {list.length > shown && <button className="btn ghost" style={{ width: '100%', marginTop: 16 }} onClick={() => setShown((n) => n + PAGE)}>Show more of {list.length}</button>}
        </>
      )}
      {open && <Editor row={open === 'new' ? null : open} groups={groups} gears={gears} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void load())} />}
    </>
  );
}

function Editor({ row, groups, gears, onClose, onSaved }: { row: Row | null; groups: string[]; gears: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState({
    name: row?.name ?? '', muscle_group: row?.muscle_group ?? '', equipment: row?.equipment ?? '', difficulty: row?.difficulty ?? 'Beginner', category: row?.category ?? 'strength', is_compound: row?.is_compound ?? false,
    instructions: row?.instructions ?? '', video_url: row?.video_url ?? '', gif_url: row?.gif_url ?? '', gif_url_female: row?.gif_url_female ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || !f.muscle_group.trim() || !f.equipment.trim()) return setError('Fill in the name, the muscle and the equipment');
    if (f.video_url.trim() && !youtubeIdFrom(f.video_url)) return setError("The video link isn't a YouTube link");
    const patch: Record<string, unknown> = {
      name: f.name.trim(), muscle_group: f.muscle_group.trim(), equipment: f.equipment.trim(), difficulty: f.difficulty, category: f.category, is_compound: f.is_compound,
      instructions: f.instructions.trim() || null, video_url: f.video_url.trim() || null, gif_url: f.gif_url || null, gif_url_female: f.gif_url_female || null,
    };
    // A still belongs to its demo: with a new demo, the old still would show the wrong thing.
    if (row && patch.gif_url !== row.gif_url) patch.thumbnail_url = null;
    if (row && patch.gif_url_female !== row.gif_url_female) patch.thumbnail_url_female = null;
    setBusy(true);
    const { error: e2 } = row ? await supabase.from('exercises').update(patch).eq('id', row.id) : await supabase.from('exercises').insert(patch);
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(row ? 'Exercise saved' : `"${f.name.trim()}" is in the library`);
    onSaved();
  }

  async function remove() {
    if (!row) return;
    setBusy(true);
    const [inPlans, inTemplates] = await Promise.all([
      supabase.from('workout_plan_exercises').select('id', { count: 'exact', head: true }).eq('exercise_id', row.id),
      supabase.from('workout_plan_template_exercises').select('id', { count: 'exact', head: true }).eq('exercise_id', row.id),
    ]);
    setBusy(false);
    if (inPlans.error || inTemplates.error) return setError((inPlans.error ?? inTemplates.error)!.message);
    // Deleting it would silently take it out of those plans, with the sets members logged on it.
    if (inPlans.count || inTemplates.count) return setError(`It can't be deleted: it is used ${count(inPlans.count ?? 0, 'time')} in members' plans and ${count(inTemplates.count ?? 0, 'time')} in the plan library.`);
    if (!(await confirm({ title: `Delete "${row.name}"?`, body: 'No plan uses it.', action: 'Delete exercise', danger: true }))) return;
    const { error: e } = await supabase.from('exercises').delete().eq('id', row.id);
    if (e) return setError(e.message);
    toast('Exercise deleted');
    onSaved();
  }

  const demo = (key: 'gif_url' | 'gif_url_female', label: string) => (
    <div style={{ flex: 1, minWidth: 210 }}>
      <div className="pic" style={{ marginBottom: 8 }}><span className="plate">{f[key] ? <img src={f[key]} alt={`${label} demo`} /> : 'No demo'}</span></div>
      <div className="row" style={{ gap: 6 }}>
        <strong style={{ flex: 1 }}>{label}</strong>
        <Upload folder="exercise-gifs" accept="image/gif,image/webp,image/*" label={f[key] ? 'Change' : 'Upload'} onUploaded={(url) => put({ [key]: url })} />
        {f[key] && <button type="button" className="btn ghost small" onClick={() => put({ [key]: '' })}>Remove</button>}
      </div>
    </div>
  );

  return (
    <Modal title={row ? row.name : 'Add an exercise'} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: 14 }}>
        <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>{demo('gif_url', 'Men')}{demo('gif_url_female', 'Women')}</div>
        <label className="field">Name<input value={f.name} onChange={(e) => put({ name: e.target.value })} /></label>
        <div className="row">
          <label className="field grow">Muscle<input list="ex-groups" value={f.muscle_group} onChange={(e) => put({ muscle_group: e.target.value })} /><datalist id="ex-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></label>
          <label className="field grow">Equipment<input list="ex-gear" value={f.equipment} onChange={(e) => put({ equipment: e.target.value })} /><datalist id="ex-gear">{gears.map((g) => <option key={g} value={g} />)}</datalist></label>
          <label className="field">Kind<select value={f.category} onChange={(e) => put({ category: e.target.value as 'strength' })}><option value="strength">Strength</option><option value="cardio">Cardio</option><option value="stretch">Stretch</option></select></label>
          <label className="field">Level<select value={f.difficulty} onChange={(e) => put({ difficulty: e.target.value })}>{[...new Set([...LEVELS, f.difficulty])].map((d) => <option key={d}>{d}</option>)}</select></label>
        </div>
        <label className="field">Steps, one per line<textarea rows={6} value={f.instructions} onChange={(e) => put({ instructions: e.target.value })} /></label>
        <label className="field">YouTube video (optional)<input type="url" value={f.video_url} onChange={(e) => put({ video_url: e.target.value })} placeholder="https://youtu.be/" /></label>
        <label><input type="checkbox" checked={f.is_compound} onChange={(e) => put({ is_compound: e.target.checked })} />Compound lift: the app adds weight in 5 kg steps</label>
        {row?.slug && <p className="muted">The app matches 3D figures and form check to this exercise by itself. A new name doesn't break that.</p>}
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {row && <button type="button" className="btn danger" disabled={busy} onClick={remove}>Delete</button>}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Working' : row ? 'Save exercise' : 'Add exercise'}</button>
        </div>
      </form>
    </Modal>
  );
}
