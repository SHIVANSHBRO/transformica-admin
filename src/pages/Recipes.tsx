import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Recipe } from '../types';
import { Upload } from '../components/Upload';
import { count } from '../lib/format';
import { Chips, Empty, Loading, Modal, PageHead, useConfirm, useToast } from '../ui/kit';

type Filter = 'all' | 'veg' | 'vegan' | 'egg' | 'non_veg' | 'featured';
const DIET: Record<string, string> = { veg: 'Veg', vegan: 'Vegan', egg: 'Egg', non_veg: 'Non-veg' };
const fits = (r: Recipe, f: Filter) => (f === 'all' ? true : f === 'featured' ? r.featured : r.diet_type === f);
/** Our own pictures have a small copy beside them. */
const small = (url: string) => (/\/recipes\/v\d+\/.+\.webp$/.test(url) && !url.endsWith('.thumb.webp') ? url.replace(/\.webp$/, '.thumb.webp') : url);

export function Recipes() {
  const [rows, setRows] = useState<Recipe[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<Recipe | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('recipes').select('*').order('featured', { ascending: false }).order('name');
    setError(e?.message ?? null);
    setRows((data as Recipe[]) ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (rows ?? []).filter((r) => fits(r, filter) && words.every((w) => `${r.name} ${r.tag ?? ''} ${(r.ingredients ?? []).join(' ')}`.toLowerCase().includes(w)));
  const filters = ([['all', 'All'], ['featured', 'On Discover'], ['veg', 'Veg'], ['vegan', 'Vegan'], ['egg', 'Egg'], ['non_veg', 'Non-veg']] as [Filter, string][]).map(([key, label]) => ({ key, label, count: rows ? rows.filter((r) => fits(r, key)).length : undefined }));

  return (
    <>
      <PageHead title="Recipes" sub="In the app under Library, Diet and recipes"><button className="btn" onClick={() => setOpen('new')}>Add recipe</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The recipes didn't load: {error}</div>}
      <div className="row" style={{ marginBottom: 16 }}>
        <input className="grow" type="search" aria-label="Search recipes" placeholder="Search: paneer, oats, breakfast" style={{ maxWidth: 380 }} value={q} onChange={(e) => setQ(e.target.value)} />
        <Chips value={filter} onChange={setFilter} items={filters} />
      </div>
      {!rows ? <section className="card"><Loading rows={8} /></section> : list.length === 0 ? <section className="card"><Empty icon="recipes" title="No recipe matches" /></section> : (
        <div className="pics" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(212px, 1fr))' }}>
          {list.map((r) => (
            <button key={r.id} className="pic photo" onClick={() => setOpen(r)}>
              <span className="plate">{r.image_url ? <img src={small(r.image_url)} alt="" loading="lazy" onError={(e) => (r.image_url && e.currentTarget.src !== r.image_url ? (e.currentTarget.src = r.image_url) : (e.currentTarget.style.visibility = 'hidden'))} /> : 'No picture'}</span>
              <span className="words">
                <b>{r.name}</b>
                <span className="muted">{r.kcal} kcal, {Number(r.protein_g)} g protein</span>
                <span className="row" style={{ gap: 5, marginTop: 5 }}>
                  {r.featured && <span className="badge ok">On Discover</span>}
                  <span className={`badge ${r.diet_type ? 'dim' : 'warn'}`}>{r.diet_type ? DIET[r.diet_type] : 'No diet set'}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {rows && <p className="muted" style={{ marginTop: 14 }}>{count(list.length, 'recipe')}</p>}
      {open && <Editor recipe={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void load())} />}
    </>
  );
}

function Editor({ recipe, onClose, onSaved }: { recipe: Recipe | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const s = (v: unknown) => (v == null ? '' : String(v));
  const [f, setF] = useState({
    name: s(recipe?.name), kcal: s(recipe?.kcal), protein: s(recipe?.protein_g), carbs: s(recipe?.carbs_g), fat: s(recipe?.fat_g), tag: s(recipe?.tag), prep: s(recipe?.prep_time_min), servings: s(recipe?.servings),
    ingredients: (recipe?.ingredients ?? []).join('\n'), instructions: s(recipe?.instructions), image: s(recipe?.image_url), diet: s(recipe?.diet_type), tip: s(recipe?.tip), featured: recipe?.featured ?? false,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));
  const text = (k: 'name' | 'tag' | 'kcal' | 'protein' | 'carbs' | 'fat' | 'prep' | 'servings', label: string, more: object = {}) => (
    <label className="field" style={{ flex: 1, minWidth: 100 }}>{label}<input value={f[k]} onChange={(e) => put({ [k]: e.target.value })} {...more} /></label>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const num = (v: string) => (v.trim() === '' ? null : Number(v));
    const n = { kcal: num(f.kcal), protein: num(f.protein), carbs: num(f.carbs), fat: num(f.fat), prep: num(f.prep), servings: num(f.servings) };
    if (!f.name.trim()) return setError('Give the recipe a name');
    if (!n.kcal || !(n.kcal > 0) || n.protein == null) return setError('Enter the calories and the protein in one serving');
    if (Object.values(n).some((x) => x != null && (!Number.isFinite(x) || x < 0))) return setError('One of the numbers isn\'t a number');
    if (!f.diet) return setError('Pick veg, vegan, egg or non-veg, so members can filter for it');
    const lines = f.ingredients.split('\n').map((x) => x.trim()).filter(Boolean);
    const row = {
      name: f.name.trim(), kcal: Math.round(n.kcal), protein_g: n.protein, carbs_g: n.carbs, fat_g: n.fat, tag: f.tag.trim() || null, prep_time_min: n.prep, servings: n.servings, diet_type: f.diet,
      tip: f.tip.trim() || null, ingredients: lines.length ? lines : null, instructions: f.instructions.trim() || null, image_url: f.image || null, featured: f.featured,
    };
    setBusy(true);
    const { error: e2 } = recipe ? await supabase.from('recipes').update(row).eq('id', recipe.id) : await supabase.from('recipes').insert(row);
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(recipe ? 'Recipe saved' : `"${row.name}" is in the app`);
    onSaved();
  }
  async function remove() {
    if (!recipe || !(await confirm({ title: `Delete "${recipe.name}"?`, action: 'Delete recipe', danger: true }))) return;
    const { error: e } = await supabase.from('recipes').delete().eq('id', recipe.id);
    if (e) return setError(e.message);
    toast('Recipe deleted');
    onSaved();
  }

  return (
    <Modal title={recipe ? 'Edit recipe' : 'Add a recipe'} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: 14 }}>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="pic photo" style={{ width: 210 }}><span className="plate">{f.image ? <img src={f.image} alt="" /> : 'No picture'}</span></div>
          <div className="row"><Upload folder="recipes" accept="image/*" label={f.image ? 'Change picture' : 'Upload picture'} onUploaded={(image) => put({ image })} />{f.image && <button type="button" className="btn ghost small" onClick={() => put({ image: '' })}>Remove</button>}</div>
        </div>
        <div className="row">{text('name', 'Name')}{text('tag', 'Tag (optional)', { placeholder: 'Breakfast' })}</div>
        <div>
          <div className="row">{text('kcal', 'Calories', { inputMode: 'numeric' })}{text('protein', 'Protein (g)', { inputMode: 'decimal' })}{text('carbs', 'Carbs (g)', { inputMode: 'decimal' })}{text('fat', 'Fat (g)', { inputMode: 'decimal' })}</div>
          <p className="muted" style={{ marginTop: 5 }}>For one serving, not the whole pot.</p>
        </div>
        <div className="row">
          {text('servings', 'Servings', { inputMode: 'numeric' })}{text('prep', 'Minutes in all', { inputMode: 'numeric' })}
          <label className="field" style={{ flex: 1, minWidth: 120 }}>Diet<select value={f.diet} onChange={(e) => put({ diet: e.target.value })}><option value="">Pick one</option>{Object.entries(DIET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <label className="field">Ingredients, one per line<textarea rows={6} value={f.ingredients} onChange={(e) => put({ ingredients: e.target.value })} /></label>
        <label className="field">Steps, one per line<textarea rows={6} value={f.instructions} onChange={(e) => put({ instructions: e.target.value })} /></label>
        <label className="field">Tip (optional)<textarea rows={2} value={f.tip} onChange={(e) => put({ tip: e.target.value })} /></label>
        <label><input type="checkbox" checked={f.featured} onChange={(e) => put({ featured: e.target.checked })} />Show it on the Discover page too</label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {recipe && <button type="button" className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Saving' : recipe ? 'Save recipe' : 'Add recipe'}</button>
        </div>
      </form>
    </Modal>
  );
}
