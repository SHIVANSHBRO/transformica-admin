import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { DIET_GOAL_LABELS, DIET_TYPE_LABELS, DietGoal, DietMeal, DietMealItem, DietTemplate, DietType } from '../types';
import { AssignMembers } from '../components/AssignMembers';
import { count } from '../lib/format';
import { assignDiet } from '../lib/members';
import { Icon } from '../ui/Icon';
import { Empty, Loading, Modal, PageHead, Switch, useConfirm, useToast } from '../ui/kit';

const BANDS: [string, string][] = [['0-1800', 'Under 1,800 kcal'], ['1800-2400', '1,800 to 2,400'], ['2400-3000', '2,400 to 3,000'], ['3000-3600', '3,000 to 3,600'], ['3600-9999', 'Over 3,600'], ['none', 'No calories set']];
const macroLine = (m: { kcal?: number | null; protein_g?: number | null; carbs_g?: number | null; fat_g?: number | null }) =>
  [m.kcal != null && `${m.kcal} kcal`, m.protein_g != null && `${m.protein_g} g protein`, m.carbs_g != null && `${m.carbs_g} g carbs`, m.fat_g != null && `${m.fat_g} g fat`].filter(Boolean).join(', ');
const itemLine = (items: DietMealItem[]) => items.map((it) => `${it.name}${it.qty ? ` (${it.qty})` : ''}${it.kcal ? `, ${it.kcal} kcal` : ''}`).join(' · ');

export function DietPlans() {
  const toast = useToast();
  const [templates, setTemplates] = useState<DietTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [goal, setGoal] = useState('');
  const [type, setType] = useState('');
  const [band, setBand] = useState('');
  const [seen, setSeen] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [giving, setGiving] = useState<DietTemplate | null>(null);
  const [editing, setEditing] = useState<DietTemplate | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('diet_plan_templates').select('*');
    setError(e?.message ?? null);
    setTemplates((data as DietTemplate[]) ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const [lo, hi] = band.split('-').map(Number);
    return (templates ?? [])
      .filter((t) => words.every((w) => `${t.title} ${t.notes ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(w)) && (!goal || t.goal === goal) && (!type || t.diet_type === type))
      .filter((t) => !band || (band === 'none' ? t.daily_kcal == null : t.daily_kcal != null && t.daily_kcal >= lo && t.daily_kcal < hi))
      .filter((t) => !seen || (seen === 'member') === !!t.member_visible)
      .sort((a, b) => (a.goal ?? '').localeCompare(b.goal ?? '') || (a.daily_kcal ?? 0) - (b.daily_kcal ?? 0) || a.title.localeCompare(b.title));
  }, [templates, q, goal, type, band, seen]);

  // Members read only member_visible plans, and can follow one only while no
  // plan from a coach is active on them; the database enforces both.
  async function publish(t: DietTemplate, on: boolean) {
    const { error: e } = await supabase.from('diet_plan_templates').update({ member_visible: on }).eq('id', t.id);
    if (e) return toast(e.message, 'error');
    setTemplates((all) => all?.map((x) => (x.id === t.id ? { ...x, member_visible: on } : x)) ?? null);
    toast(on ? `Members can follow "${t.title}" themselves now` : `"${t.title}" is hidden from members`);
  }

  return (
    <>
      <PageHead title="Diet plans" sub="Give a plan from here, or open a member to see and change theirs"><button className="btn" onClick={() => setEditing('new')}><Icon name="plus" size={16} />New plan</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The plans didn't load: {error}</div>}
      <section className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input type="search" className="grow" aria-label="Search plans" placeholder="Search: PCOS, keto, Navratri" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="inline" aria-label="Goal" value={goal} onChange={(e) => setGoal(e.target.value)}><option value="">All goals</option>{Object.entries(DIET_GOAL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="inline" aria-label="Diet" value={type} onChange={(e) => setType(e.target.value)}><option value="">All diets</option>{Object.entries(DIET_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="inline" aria-label="Calories" value={band} onChange={(e) => setBand(e.target.value)}><option value="">Any calories</option>{BANDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="inline" aria-label="Who sees it" value={seen} onChange={(e) => setSeen(e.target.value)}><option value="">All plans</option><option value="member">Members can follow</option><option value="admin">Admins only</option></select>
          <span className="muted">{count(list.length, 'plan')}</span>
        </div>
        {!templates ? <Loading rows={8} /> : list.length === 0 ? <Empty icon="diets" title={templates.length ? 'No plan matches' : 'No plans yet'} /> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Plan</th><th className="r">Kcal</th><th className="r">Protein</th><th>Diet</th><th>Goal</th><th>Members can follow it</th><th /></tr></thead>
            <tbody>
              {list.map((t) => (
                <Fragment key={t.id}>
                  <tr>
                    <td><button className="linklike" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>{t.title}</button></td>
                    <td className="r num">{t.daily_kcal?.toLocaleString('en-IN')}</td><td className="r num">{t.daily_protein_g ? `${t.daily_protein_g} g` : ''}</td><td className="muted">{DIET_TYPE_LABELS[t.diet_type] ?? t.diet_type}</td><td className="muted">{t.goal ? DIET_GOAL_LABELS[t.goal] : ''}</td>
                    <td><Switch label={`Members can follow ${t.title}`} on={!!t.member_visible} onChange={(on) => publish(t, on)} /></td>
                    <td><div className="row-actions"><button className="btn small" onClick={() => setGiving(t)}>Give</button><button className="btn ghost small" onClick={() => setEditing(t)}>Edit</button></div></td>
                  </tr>
                  {open === t.id && (
                    <tr><td colSpan={7} className="opened">
                      {t.description && <p style={{ maxWidth: '72ch', marginBottom: 8 }}>{t.description}</p>}
                      {/* Every option is shown: whoever gives this plan hands over the whole menu. */}
                      {t.meals.map((m, i) => (
                        <div key={i} style={{ padding: '4px 0', maxWidth: '110ch' }}>
                          <strong>{m.meal}</strong> <span className="muted">{macroLine(m)}</span>
                          {(m.options?.length ?? 0) > 1 ? m.options!.map((o, k) => <div key={k}><span className="muted">{o.label || `Option ${k + 1}`}:</span> {itemLine(o.items)}</div>) : <div>{itemLine(m.items)}</div>}
                        </div>
                      ))}
                      {t.notes && <p className="muted" style={{ marginTop: 8, maxWidth: '72ch', whiteSpace: 'pre-wrap' }}>{t.notes}</p>}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      {giving && <AssignMembers title={giving.title} option="Set its calories and macros as their daily targets too" assign={(ids, targets) => assignDiet(giving, ids, targets)} onClose={() => setGiving(null)} />}
      {editing && <PlanEditor plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), setOpen(null), void load())} />}
    </>
  );
}

/* ---------- editor ---------- */

// Every meal is edited as a list of menus. A meal with one menu is saved the
// plain way; with more, `items` repeats the first (what older app versions read).
type Menu = { label: string; items: DietMealItem[]; kcal?: number | null; protein_g?: number | null; carbs_g?: number | null; fat_g?: number | null };
type Meal = { rest: DietMeal; name: string; menus: Menu[] };
const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;
const MACRO_LABEL = { kcal: 'Calories', protein_g: 'Protein (g)', carbs_g: 'Carbs (g)', fat_g: 'Fat (g)' };
const emptyItem = (): DietMealItem => ({ name: '', qty: '', kcal: '' });
const emptyMeal = (meal: string): Meal => ({ rest: { meal, items: [] }, name: meal, menus: [{ label: '', items: [emptyItem()] }] });

const toDraft = (m: DietMeal): Meal => ({
  rest: m, name: m.meal,
  menus: (m.options?.length ? (m.options as Menu[]) : [{ label: '', items: m.items, ...Object.fromEntries(MACROS.map((k) => [k, m[k]])) }]).map((o) => ({ ...o, items: o.items.map((it) => ({ ...it })) })),
});

function PlanEditor({ plan, onClose, onSaved }: { plan: DietTemplate | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const n = (v: number | null | undefined) => (v == null ? '' : String(v));
  const [f, setF] = useState({
    title: plan?.title ?? '', type: plan?.diet_type ?? ('veg' as DietType), goal: plan?.goal ?? ('' as DietGoal | ''), notes: plan?.notes ?? '', description: plan?.description ?? '',
    kcal: n(plan?.daily_kcal), protein_g: n(plan?.daily_protein_g), carbs_g: n(plan?.daily_carbs_g), fat_g: n(plan?.daily_fat_g),
  });
  const [meals, setMeals] = useState<Meal[]>(() => (plan ? plan.meals.map(toDraft) : ['Breakfast', 'Lunch', 'Dinner'].map(emptyMeal)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setMeal = (i: number, p: Partial<Meal>) => (setMeals((all) => all.map((m, j) => (j === i ? { ...m, ...p } : m))), setError(null));
  const setMenu = (i: number, k: number, p: Partial<Menu>) => setMeal(i, { menus: meals[i].menus.map((o, l) => (l === k ? { ...o, ...p } : o)) });
  const setItem = (i: number, k: number, x: number, p: Partial<DietMealItem>) => setMenu(i, k, { items: meals[i].menus[k].items.map((it, y) => (y === x ? { ...it, ...p } : it)) });

  async function save() {
    if (!f.title.trim()) return setError('Give the plan a name');
    const day = MACROS.map((k) => (f[k].trim() === '' ? null : Number(f[k])));
    if (day.some((v) => v != null && !(v >= 0 && v < 20000))) return setError('Check the daily calories and macros');
    const out: DietMeal[] = [];
    for (const m of meals) {
      const menus = m.menus.map((o) => ({ ...o, items: o.items.filter((it) => it.name.trim()).map((it) => ({ ...it, name: it.name.trim(), qty: it.qty.trim(), kcal: typeof it.kcal === 'string' ? it.kcal.trim() : it.kcal })) })).filter((o) => o.items.length);
      if (!menus.length) continue;
      if (!m.name.trim()) return setError('One of the meals has no name');
      if (menus.some((o) => MACROS.some((k) => o[k] != null && !(Number(o[k]) >= 0)))) return setError(`${m.name}: check the calories and macros`);
      const { options: had, ...rest } = m.rest;
      // With several options the meal repeats the first one's totals too, if it had totals of its own.
      const numbers = Object.fromEntries(MACROS.map((k) => [k, menus.length > 1 && m.rest[k] == null ? null : menus[0][k] ?? (menus.length > 1 ? m.rest[k] : null)]).filter(([, v]) => v != null));
      for (const k of MACROS) delete rest[k];
      out.push(menus.length > 1 || had?.length ? { ...rest, meal: m.name.trim(), items: menus[0].items, ...numbers, options: menus.map((o, k) => ({ ...o, label: o.label.trim() || `Option ${k + 1}` })) } : { ...rest, meal: m.name.trim(), items: menus[0].items, ...numbers });
    }
    if (!out.length) return setError('Add at least one food');
    setBusy(true);
    const row = {
      title: f.title.trim(), diet_type: f.type, goal: f.goal || null, daily_kcal: day[0] && Math.round(day[0]), daily_protein_g: day[1] && Math.round(day[1]), daily_carbs_g: day[2] && Math.round(day[2]), daily_fat_g: day[3] && Math.round(day[3]),
      meals: out, notes: f.notes.trim() || null, description: f.description.trim() || null,
    };
    const { error: e } = plan ? await supabase.from('diet_plan_templates').update(row).eq('id', plan.id) : await supabase.from('diet_plan_templates').insert(row);
    setBusy(false);
    if (e) return setError(e.message);
    toast(plan ? 'Plan saved. Members who already have it keep their copy.' : `"${row.title}" is in the library`);
    onSaved();
  }
  async function remove() {
    if (!plan || !(await confirm({ title: `Delete "${plan.title}"?`, body: 'Members who already have it keep their copy.', action: 'Delete plan', danger: true }))) return;
    const { error: e } = await supabase.from('diet_plan_templates').delete().eq('id', plan.id);
    if (e) return setError(e.message);
    toast('Plan deleted');
    onSaved();
  }

  return (
    <Modal title={plan ? 'Edit plan' : 'New diet plan'} onClose={onClose} className="wide">
      <div className="stack" style={{ gap: 13 }}>
        <div className="row">
          <label className="field" style={{ flex: 3, minWidth: 220 }}>Name<input value={f.title} onChange={(e) => (setF({ ...f, title: e.target.value }), setError(null))} /></label>
          <label className="field grow">Diet<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as DietType })}>{Object.entries(DIET_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field grow">Goal<select value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value as DietGoal | '' })}><option value="">Not set</option>{Object.entries(DIET_GOAL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <div className="row">{MACROS.map((k) => <label key={k} className="field" style={{ flex: 1, minWidth: 92 }}>{MACRO_LABEL[k]} a day<input inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}</div>
        <div>
          {meals.map((m, i) => (
            <div className="meal-block" key={i}>
              <div className="row">
                <input className="inline" aria-label="Meal name" style={{ fontWeight: 700, flex: 1, minWidth: 160, maxWidth: 320 }} value={m.name} onChange={(e) => setMeal(i, { name: e.target.value })} />
                <div className="spacer" />
                <button className="btn ghost small" onClick={() => setMeal(i, { menus: [...m.menus, { label: `Option ${m.menus.length + 1}`, items: [emptyItem()] }] })}>Add an option</button>
                <button className="btn danger small" onClick={() => setMeals(meals.filter((_, j) => j !== i))}>Remove meal</button>
              </div>
              {m.menus.map((o, k) => (
                <div key={k} style={{ marginTop: 10, paddingTop: k ? 10 : 0, borderTop: k ? '1px solid var(--hairline)' : undefined }}>
                  {m.menus.length > 1 && <div className="row"><input className="inline" aria-label="Option name" style={{ width: 220 }} value={o.label} onChange={(e) => setMenu(i, k, { label: e.target.value })} /><button className="btn ghost small" onClick={() => setMeal(i, { menus: m.menus.filter((_, l) => l !== k) })}>Remove option</button></div>}
                  {o.items.map((it, x) => (
                    <div className="item-row" key={x}>
                      <input aria-label="Food" placeholder="Food" value={it.name} onChange={(e) => setItem(i, k, x, { name: e.target.value })} />
                      <input aria-label="How much" placeholder="How much" value={it.qty} onChange={(e) => setItem(i, k, x, { qty: e.target.value })} />
                      <input aria-label="Calories" placeholder="kcal" value={it.kcal} onChange={(e) => setItem(i, k, x, { kcal: e.target.value })} />
                      <button className="icon-btn" aria-label={`Remove ${it.name || 'food'}`} onClick={() => setMenu(i, k, { items: o.items.filter((_, y) => y !== x) })}><Icon name="close" size={14} /></button>
                    </div>
                  ))}
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn ghost small" onClick={() => setMenu(i, k, { items: [...o.items, emptyItem()] })}><Icon name="plus" size={14} />Add food</button>
                    <div className="spacer" />
                    <span className="muted">Total</span>
                    {MACROS.map((key) => <input key={key} className="inline" aria-label={`${MACRO_LABEL[key]} in this ${m.menus.length > 1 ? 'option' : 'meal'}`} placeholder={{ kcal: 'kcal', protein_g: 'protein', carbs_g: 'carbs', fat_g: 'fat' }[key]} inputMode="decimal" style={{ width: 74 }} value={o[key] ?? ''} onChange={(e) => setMenu(i, k, { [key]: e.target.value.trim() === '' ? null : Number(e.target.value.replace(/[^\d.]/g, '')) })} />)}
                  </div>
                </div>
              ))}
            </div>
          ))}
          <button className="btn ghost small" onClick={() => setMeals([...meals, emptyMeal('Snack')])}><Icon name="plus" size={14} />Add meal</button>
        </div>
        <label className="field">What it is, on the plan card in the app<textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <label className="field">Notes for whoever follows it<textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {plan && <button className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save plan'}</button>
        </div>
      </div>
    </Modal>
  );
}
