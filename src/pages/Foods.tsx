import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { useDirectory } from '../lib/directory';
import { fetchAll } from '../lib/fetchAll';
import { ago, count, day } from '../lib/format';
import { useQueue } from '../lib/queue';
import { href } from '../lib/router';
import { Empty, Loading, Modal, PageHead, Tabs, useConfirm, useToast } from '../ui/kit';

type Food = { id: string; name: string; serving: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number; diet: 'veg' | 'egg' | 'non_veg'; category: string; aliases: string | null; verified: boolean };
type Request = { id: string; user_id: string; query: string; status: string; created_at: string };
type Label = { name: string; kcal_100g: number | null; protein_100g: number | null; carbs_100g: number | null; fat_100g: number | null; kcal_serving: number | null; protein_serving: number | null; carbs_serving: number | null; fat_serving: number | null; serving_g: number | null };
type Pack = Label & { barcode: string; source: string; confirmations: number; updated_at: string };
type Read = Label & { id: string; barcode: string; user_id: string; created_at: string };
type Miss = { barcode: string; scans: number; last_seen: string };
type TabKey = 'requests' | 'foods' | 'packs';

const DIET = { veg: 'Veg', egg: 'Egg', non_veg: 'Non-veg' } as const;
const LABEL_KEYS = ['kcal', 'protein', 'carbs', 'fat'] as const;
const PAGE = 60;
const labelLine = (l: Label) => {
  const per = l.kcal_100g != null ? '100g' : 'serving';
  const v = (k: (typeof LABEL_KEYS)[number]) => l[`${k}_${per}` as keyof Label];
  return v('kcal') == null ? 'No calories read' : `${Math.round(Number(v('kcal')))} kcal, ${v('protein') ?? 0} g protein per ${per === '100g' ? '100 g' : `serving${l.serving_g ? ` of ${l.serving_g} g` : ''}`}`;
};

export function Foods() {
  const dir = useDirectory();
  const queue = useQueue();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<TabKey>('requests');
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [foods, setFoods] = useState<Food[] | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [reads, setReads] = useState<Read[]>([]);
  const [misses, setMisses] = useState<Miss[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<{ food?: Food; name?: string; request?: Request } | null>(null);
  const [pack, setPack] = useState<Partial<Pack> | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, f, p, s, m] = await Promise.all([
        fetchAll<Request>((a, b) => supabase.from('food_requests').select('*').eq('status', 'open').order('created_at').order('id').range(a, b)),
        fetchAll<Food>((a, b) => supabase.from('food_items').select('*').order('name').order('id').range(a, b)),
        fetchAll<Pack>((a, b) => supabase.from('barcode_foods').select('*').order('updated_at', { ascending: false }).order('barcode').range(a, b)),
        fetchAll<Read>((a, b) => supabase.from('barcode_submissions').select('*').order('created_at', { ascending: false }).order('id').range(a, b)),
        fetchAll<Miss>((a, b) => supabase.from('barcode_misses').select('barcode, scans, last_seen').order('scans', { ascending: false }).order('barcode').range(a, b)),
      ]);
      setRequests(r);
      setFoods(f);
      setPacks(p);
      setReads(s);
      setMisses(m);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const known = useMemo(() => new Set(packs.map((p) => p.barcode)), [packs]);
  // One row per pack somebody scanned that isn't shared yet: read by a member, or never found.
  const waiting = useMemo(() => {
    const by = new Map<string, { barcode: string; reads: Read[]; scans: number; at: string }>();
    for (const r of reads) if (!known.has(r.barcode)) {
      const row = by.get(r.barcode) ?? { barcode: r.barcode, reads: [], scans: 0, at: r.created_at };
      row.reads.push(r);
      by.set(r.barcode, row);
    }
    for (const m of misses) if (!known.has(m.barcode)) {
      const row = by.get(m.barcode) ?? { barcode: m.barcode, reads: [], scans: 0, at: m.last_seen };
      row.scans = m.scans;
      by.set(m.barcode, row);
    }
    return [...by.values()].sort((a, b) => b.reads.length - a.reads.length || b.scans - a.scans);
  }, [reads, misses, known]);

  const categories = useMemo(() => [...new Set((foods ?? []).map((f) => f.category))].sort(), [foods]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (foods ?? []).filter((f) => (!category || f.category === category) && words.every((w) => `${f.name} ${f.aliases ?? ''}`.toLowerCase().includes(w)));

  async function settle(r: Request, status: 'added' | 'rejected') {
    const { error: e } = await supabase.from('food_requests').update({ status }).eq('id', r.id);
    if (e) return toast(e.message, 'error');
    if (status === 'rejected') toast('Request closed');
    await load();
    void queue.reload();
  }
  async function removeFood(f: Food) {
    if (!(await confirm({ title: `Delete "${f.name}"?`, body: 'Nobody can find it in search any more. Meals already logged stay.', action: 'Delete food', danger: true }))) return;
    const { error: e } = await supabase.from('food_items').delete().eq('id', f.id);
    if (e) return toast(e.message, 'error');
    toast('Food deleted');
    setEditing(null);
    void load();
  }
  async function removePack(p: Partial<Pack>) {
    if (!(await confirm({ title: `Delete "${p.name}"?`, body: 'The next scan of this barcode looks elsewhere again.', action: 'Delete pack', danger: true }))) return;
    const { error: e } = await supabase.from('barcode_foods').delete().eq('barcode', p.barcode!);
    if (e) return toast(e.message, 'error');
    toast('Pack deleted');
    setPack(null);
    void load();
  }

  return (
    <>
      <PageHead title="Foods" sub="What members find when they search for a food or scan a pack">
        <button className="btn" onClick={() => (tab === 'packs' ? setPack({}) : setEditing({}))}>{tab === 'packs' ? 'Add a pack' : 'Add a food'}</button>
      </PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The foods didn't load: {error}</div>}
      <Tabs value={tab} onChange={setTab} items={[{ key: 'requests', label: 'Asked for', count: requests?.length }, { key: 'foods', label: 'Food list', count: foods?.length }, { key: 'packs', label: 'Barcodes', count: packs.length + waiting.length }]} />

      {tab === 'requests' && (
        <section className="card">
          {!requests ? <Loading /> : requests.length === 0 ? <Empty title="No open requests">When a member can't find a food, they can ask for it, and it shows up here.</Empty> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Food</th><th>Asked by</th><th>When</th><th /></tr></thead>
              <tbody>{requests.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.query}</strong></td><td><a href={href('members', r.user_id, 'food')}>{dir.nameOf(r.user_id)}</a></td><td className="muted">{ago(r.created_at)}</td>
                  <td><div className="row-actions"><button className="btn small" onClick={() => setEditing({ name: r.query, request: r })}>Add it</button><button className="btn ghost small" onClick={() => settle(r, 'rejected')}>Close</button></div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      )}

      {tab === 'foods' && (
        <section className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <input className="grow" type="search" aria-label="Search foods" placeholder="Search: paneer, dal, roti" style={{ maxWidth: 420 }} value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} />
            <select className="inline" aria-label="Category" value={category} onChange={(e) => (setCategory(e.target.value), setShown(PAGE))}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
            <span className="muted">{count(list.length, 'food')}</span>
          </div>
          {!foods ? <Loading rows={8} /> : list.length === 0 ? <Empty icon="foods" title="No food matches"><button className="btn ghost small" onClick={() => setEditing({ name: q })}>Add "{q || 'a food'}"</button></Empty> : (
            <>
              <div className="table-scroll"><table>
                <thead><tr><th>Food</th><th>Serving</th><th className="r">Kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th><th>Category</th><th /></tr></thead>
                <tbody>{list.slice(0, shown).map((f) => (
                  <tr key={f.id}>
                    <td><strong>{f.name}</strong> {f.diet !== 'veg' && <span className="badge dim">{DIET[f.diet] ?? f.diet}</span>}{f.aliases && <div className="muted cell-ellipsis" title={f.aliases}>{f.aliases}</div>}</td>
                    <td className="muted">{f.serving}</td><td className="r num">{f.kcal}</td><td className="r num">{Number(f.protein_g)} g</td><td className="r num">{Number(f.carbs_g)} g</td><td className="r num">{Number(f.fat_g)} g</td><td className="muted">{f.category}</td>
                    <td className="r"><button className="btn ghost small" onClick={() => setEditing({ food: f })}>Edit</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
              {list.length > shown && <button className="btn ghost" style={{ width: '100%', marginTop: 12 }} onClick={() => setShown((n) => n + PAGE)}>Show more of {list.length}</button>}
            </>
          )}
        </section>
      )}

      {tab === 'packs' && (
        <>
          <section className="card">
            <h2>Waiting</h2>
            {waiting.length === 0 ? <p className="muted">No pack is waiting. Scans that find nothing, and labels members photograph, show up here.</p> : (
              <div className="table-scroll"><table>
                <thead><tr><th>Barcode</th><th>Read from the label</th><th className="r">Scans</th><th>Last</th><th /></tr></thead>
                <tbody>{waiting.map((w) => (
                  <tr key={w.barcode}>
                    <td className="num">{w.barcode}</td>
                    <td>{w.reads.length === 0 ? <span className="muted">Nobody has read it yet</span> : w.reads.slice(0, 3).map((r) => <div key={r.id}><strong>{r.name}</strong><div className="muted">{labelLine(r)}. {dir.nameOf(r.user_id)}</div></div>)}</td>
                    <td className="r num">{w.scans || w.reads.length}</td><td className="muted">{ago(w.at)}</td>
                    <td className="r"><button className="btn small" onClick={() => setPack(w.reads[0] ? { ...w.reads[0], source: undefined } : { barcode: w.barcode })}>{w.reads.length ? 'Check and share' : 'Add it'}</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <section className="card">
            <h2>Shared with everyone</h2>
            {packs.length === 0 ? <p className="muted">None yet. A label is shared when two members read it the same way, or when you share it above. Everything else comes from Open Food Facts.</p> : (
              <div className="table-scroll"><table>
                <thead><tr><th>Pack</th><th>Barcode</th><th>Checked by</th><th>Changed</th><th /></tr></thead>
                <tbody>{packs.map((p) => (
                  <tr key={p.barcode}>
                    <td><strong>{p.name}</strong><div className="muted">{labelLine(p)}</div></td><td className="num">{p.barcode}</td><td className="muted">{p.source === 'admin' ? 'An admin' : count(p.confirmations, 'member')}</td><td className="muted">{day(p.updated_at)}</td>
                    <td className="r"><button className="btn ghost small" onClick={() => setPack(p)}>Edit</button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        </>
      )}

      {editing && (
        <FoodEditor
          food={editing.food} name={editing.name} categories={categories} onClose={() => setEditing(null)} onDelete={editing.food ? () => removeFood(editing.food!) : undefined}
          onSaved={async () => {
            const r = editing.request;
            setEditing(null);
            if (r) await settle(r, 'added');
            else await load();
          }}
        />
      )}
      {pack && <PackEditor pack={pack} exists={!!pack.barcode && known.has(pack.barcode)} onClose={() => setPack(null)} onDelete={() => removePack(pack)} onSaved={() => (setPack(null), void load())} />}
    </>
  );
}

const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

function FoodEditor({ food, name, categories, onClose, onSaved, onDelete }: { food?: Food; name?: string; categories: string[]; onClose: () => void; onSaved: () => void; onDelete?: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: food?.name ?? (name ? name[0].toUpperCase() + name.slice(1) : ''), serving: food?.serving ?? '', kcal: food ? String(food.kcal) : '', protein: food ? String(food.protein_g) : '', carbs: food ? String(food.carbs_g) : '', fat: food ? String(food.fat_g) : '',
    diet: food?.diet ?? 'veg', category: food?.category ?? '', aliases: food?.aliases ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => (setF({ ...f, [k]: e.target.value }), setError(null));
  const fromMacros = Math.round((num(f.protein) || 0) * 4 + (num(f.carbs) || 0) * 4 + (num(f.fat) || 0) * 9);
  const off = num(f.kcal) > 0 && fromMacros > 0 && Math.abs(fromMacros - num(f.kcal)) > Math.max(25, num(f.kcal) * 0.2);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || !f.serving.trim() || !f.category.trim()) return setError('Fill in the name, the serving and the category');
    const n = [f.kcal, f.protein, f.carbs, f.fat].map(num);
    if (n.some((x) => !Number.isFinite(x) || x < 0)) return setError('Calories, protein, carbs and fat all need a number. Use 0 if there is none.');
    setBusy(true);
    const row = { name: f.name.trim(), serving: f.serving.trim(), kcal: Math.round(n[0]), protein_g: n[1], carbs_g: n[2], fat_g: n[3], diet: f.diet, category: f.category.trim(), aliases: f.aliases.trim() || null };
    const { error: e2 } = food ? await supabase.from('food_items').update(row).eq('id', food.id) : await supabase.from('food_items').insert({ ...row, verified: true });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(food ? 'Food saved' : `"${row.name}" is in the food list`);
    onSaved();
  }

  return (
    <Modal title={food ? 'Edit food' : 'Add a food'} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: 13 }}>
        <label className="field">Name<input value={f.name} onChange={set('name')} placeholder="Paneer bhurji" autoFocus /></label>
        <div className="row">
          <label className="field grow">One serving is<input value={f.serving} onChange={set('serving')} placeholder="1 katori (150 g)" /></label>
          <label className="field grow">Category<input list="food-cats" value={f.category} onChange={set('category')} placeholder="Sabzi & Paneer" /><datalist id="food-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></label>
          <label className="field">Diet<select value={f.diet} onChange={set('diet')}>{Object.entries(DIET).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <div className="row">
          {([['kcal', 'Calories'], ['protein', 'Protein (g)'], ['carbs', 'Carbs (g)'], ['fat', 'Fat (g)']] as const).map(([k, l]) => <label key={k} className="field" style={{ flex: 1, minWidth: 92 }}>{l}<input inputMode="decimal" value={f[k]} onChange={set(k)} /></label>)}
        </div>
        {off && <div className="note-box" style={{ margin: 0 }}>Protein, carbs and fat add up to about {fromMacros} kcal, not {f.kcal}. Check the numbers.</div>}
        <label className="field">Other names people type (optional)<input value={f.aliases} onChange={set('aliases')} placeholder="panir bhurji, scrambled paneer" /></label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {onDelete && <button type="button" className="btn danger" onClick={onDelete}>Delete</button>}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Saving' : food ? 'Save food' : 'Add food'}</button>
        </div>
      </form>
    </Modal>
  );
}

function PackEditor({ pack, exists, onClose, onSaved, onDelete }: { pack: Partial<Pack>; exists: boolean; onClose: () => void; onSaved: () => void; onDelete: () => void }) {
  const toast = useToast();
  const s = (v: unknown) => (v == null ? '' : String(v));
  const [code, setCode] = useState(pack.barcode ?? '');
  const [name, setName] = useState(pack.name ?? '');
  const [grams, setGrams] = useState(s(pack.serving_g));
  const [per, setPer] = useState({ '100g': LABEL_KEYS.map((k) => s(pack[`${k}_100g`])), serving: LABEL_KEYS.map((k) => s(pack[`${k}_serving`])) });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{8,14}$/.test(code.trim())) return setError('A barcode is 8 to 14 digits');
    if (!name.trim()) return setError('Enter the name on the pack');
    const cells = { '100g': per['100g'].map(num), serving: per.serving.map(num) };
    if ([...cells['100g'], ...cells.serving, num(grams)].some((n) => n < 0)) return setError('Numbers can\'t be below zero');
    if (!Number.isFinite(cells['100g'][0]) && !Number.isFinite(cells.serving[0])) return setError('Enter the calories per 100 g or per serving');
    const v = (n: number) => (Number.isFinite(n) ? n : null);
    const row: Record<string, unknown> = { barcode: code.trim(), name: name.trim().slice(0, 120), serving_g: v(num(grams)), source: 'admin', updated_at: new Date().toISOString() };
    LABEL_KEYS.forEach((k, i) => ((row[`${k}_100g`] = v(cells['100g'][i])), (row[`${k}_serving`] = v(cells.serving[i]))));
    setBusy(true);
    const { error: e2 } = await supabase.from('barcode_foods').upsert(row, { onConflict: 'barcode' });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(`Everyone who scans "${name.trim()}" now finds it`);
    onSaved();
  }

  return (
    <Modal title={exists ? 'Edit pack' : 'Share a pack with everyone'} onClose={onClose}>
      <form onSubmit={save} className="stack" style={{ gap: 13 }}>
        <div className="row">
          <label className="field grow">Name on the pack<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoFocus /></label>
          <label className="field">Barcode<input inputMode="numeric" value={code} readOnly={!!pack.barcode} onChange={(e) => setCode(e.target.value)} /></label>
        </div>
        {(['100g', 'serving'] as const).map((p) => (
          <fieldset key={p} style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontWeight: 700, marginBottom: 6, padding: 0 }}>{p === '100g' ? 'Per 100 g' : 'Per serving'}</legend>
            <div className="row">
              {LABEL_KEYS.map((k, i) => (
                <label key={k} className="field" style={{ flex: 1, minWidth: 92 }}>{['Calories', 'Protein (g)', 'Carbs (g)', 'Fat (g)'][i]}
                  <input inputMode="decimal" value={per[p][i]} onChange={(e) => setPer({ ...per, [p]: per[p].map((x, j) => (j === i ? e.target.value : x)) })} />
                </label>
              ))}
              {p === 'serving' && <label className="field" style={{ flex: 1, minWidth: 92 }}>Serving (g)<input inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></label>}
            </div>
          </fieldset>
        ))}
        <p className="muted">Check it against the real pack: everybody who scans it gets these numbers.</p>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {exists && <button type="button" className="btn danger" onClick={onDelete}>Delete</button>}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{busy ? 'Saving' : exists ? 'Save pack' : 'Share pack'}</button>
        </div>
      </form>
    </Modal>
  );
}
