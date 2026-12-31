import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Banner, Story, Video, youtubeIdFrom } from '../types';
import { Upload } from '../components/Upload';
import { day } from '../lib/format';
import { Icon } from '../ui/Icon';
import { Empty, Loading, Modal, PageHead, Switch, Tabs, useConfirm, useToast } from '../ui/kit';

type Tab = 'banners' | 'stories' | 'videos' | 'tutorials';

export function Content() {
  const [tab, setTab] = useState<Tab>('banners');
  return (
    <>
      <PageHead title="App content" sub="Banners, member stories, videos and the first-time tips" />
      <Tabs value={tab} onChange={setTab} items={[{ key: 'banners', label: 'Banners' }, { key: 'stories', label: 'Member stories' }, { key: 'videos', label: 'Videos' }, { key: 'tutorials', label: 'First-time tips' }]} />
      {tab === 'banners' ? <Banners /> : tab === 'stories' ? <Stories /> : tab === 'videos' ? <Videos /> : <Tutorials />}
    </>
  );
}

/* ---------- shared by banners, stories and videos ---------- */

function useList<T extends { id: string }>(table: string, orderBy: string, ascending = true) {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from(table).select('*').order(orderBy, { ascending }).order('created_at');
    setError(e?.message ?? null);
    setRows((data as T[]) ?? []);
  }, [table, orderBy, ascending]);
  useEffect(() => void load(), [load]);

  async function change(id: string, p: Partial<T>, said: string) {
    const { error: e } = await supabase.from(table).update(p as never).eq('id', id);
    if (e) return toast(e.message, 'error');
    setRows((all) => all?.map((r) => (r.id === id ? { ...r, ...p } : r)) ?? null);
    toast(said);
  }
  async function remove(id: string, name: string, said: string): Promise<boolean> {
    if (!(await confirm({ title: `Delete ${name}?`, body: 'It disappears from the app.', action: 'Delete', danger: true }))) return false;
    const { error: e } = await supabase.from(table).delete().eq('id', id);
    if (e) return toast(e.message, 'error'), false;
    toast(said);
    await load();
    return true;
  }
  /** Moves one up or down. Every row is numbered again, because old rows can share a number. */
  async function move(i: number, by: -1 | 1) {
    if (!rows?.[i + by]) return;
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setRows(next);
    const results = await Promise.all(next.map((r, n) => ((r as unknown as { sort_order: number }).sort_order === n ? null : supabase.from(table).update({ sort_order: n }).eq('id', r.id))));
    const bad = results.find((r) => r?.error);
    if (bad?.error) toast(`The order was not saved: ${bad.error.message}`, 'error');
    await load();
  }
  return { rows, error, load, change, remove, move };
}

const Order = ({ i, n, name, move }: { i: number; n: number; name: string; move: (i: number, by: -1 | 1) => void }) => (
  <>
    <button className="btn ghost small" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
    <button className="btn ghost small" aria-label={`Move ${name} down`} disabled={i === n - 1} onClick={() => move(i, 1)}>↓</button>
  </>
);

function EditorFoot({ error, busy, action, onRemove, onClose }: { error: string | null; busy: boolean; action: string; onRemove?: () => void; onClose: () => void }) {
  return (
    <>
      {error && <div className="error-box" role="alert">{error}</div>}
      <div className="row">
        {onRemove && <button type="button" className="btn danger" onClick={onRemove}>Delete</button>}
        <div className="spacer" />
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy}>{busy ? 'Saving' : action}</button>
      </div>
    </>
  );
}

/* ---------- banners ---------- */

// In-app places a banner can open (RootNavigator route names).
const SCREENS = [
  ['Plans', 'Plans and prices'], ['Workouts', 'Workouts'], ['Nutrition', 'Nutrition'], ['DietPlan', 'My diet plan'], ['RecipeLibrary', 'Recipes and diet plans'], ['ExerciseLibrary', 'Exercise library'], ['LearnHub', 'Learn'], ['Videos', 'Videos'],
  ['AashaChat', 'Chat with Aasha'], ['Goal', 'My goal'], ['BodyMeasurements', 'Measurements'], ['IntakeForm', 'Consultation form'], ['Supplements', 'Supplements store'], ['LiveClasses', 'Live classes'],
];

function Banners() {
  const list = useList<Banner>('banners', 'sort_order');
  const [open, setOpen] = useState<Banner | 'new' | null>(null);
  return (
    <section className="card">
      <div className="card-head"><h2>Banners</h2><span className="muted">They slide by on the Discover page</span><div className="spacer" /><button className="btn small" onClick={() => setOpen('new')}><Icon name="plus" size={14} />New banner</button></div>
      {list.error && <div className="error-box">{list.error}</div>}
      {!list.rows ? <Loading /> : list.rows.length === 0 ? <Empty icon="app" title="No banners">Members see no banner on Discover right now.</Empty> : (
        <div className="table-scroll"><table>
          <thead><tr><th>Banner</th><th>Opens</th><th>In the app</th><th /></tr></thead>
          <tbody>
            {list.rows.map((b, i) => (
              <tr key={b.id}>
                <td><div className="person"><span style={{ width: 64, height: 36, borderRadius: 7, flex: 'none', background: b.image_url ? `center/cover url("${b.image_url}")` : `linear-gradient(120deg, ${b.color_start}, ${b.color_end})` }} /><div><button className="linklike" onClick={() => setOpen(b)}>{b.title}</button><div className="muted">{b.subtitle}</div></div></div></td>
                <td className="muted cell-ellipsis">{b.link_type === 'none' ? 'Nothing' : b.link_type === 'url' ? b.link_value : SCREENS.find((s) => s[0] === b.link_value)?.[1] ?? b.link_value}</td>
                <td><Switch label={`Show ${b.title}`} on={b.active} onChange={(active) => list.change(b.id, { active }, active ? 'Banner is showing' : 'Banner is hidden')} /></td>
                <td><div className="row-actions"><Order i={i} n={list.rows!.length} name={b.title} move={list.move} /><button className="btn ghost small" onClick={() => setOpen(b)}>Edit</button></div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {open && <BannerEditor banner={open === 'new' ? null : open} next={list.rows?.length ?? 0} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void list.load())} onRemove={async (b) => (await list.remove(b.id, `"${b.title}"`, 'Banner deleted')) && setOpen(null)} />}
    </section>
  );
}

function BannerEditor({ banner, next, onClose, onSaved, onRemove }: { banner: Banner | null; next: number; onClose: () => void; onSaved: () => void; onRemove: (b: Banner) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: banner?.title ?? '', subtitle: banner?.subtitle ?? '', image: banner?.image_url ?? '', from: banner?.color_start ?? '#2e5cf6', to: banner?.color_end ?? '#17c07a', type: banner?.link_type ?? ('none' as Banner['link_type']), link: banner?.link_value ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return setError('Write what the banner says');
    if (f.type === 'screen' && !f.link) return setError('Pick the page it opens');
    if (f.type === 'url' && !/^https?:\/\/\S+$/.test(f.link.trim())) return setError('The web link should start with https://');
    const row = { title: f.title.trim(), subtitle: f.subtitle.trim() || null, image_url: f.image || null, color_start: f.from, color_end: f.to, link_type: f.type, link_value: f.type === 'none' ? null : f.link.trim() };
    setBusy(true);
    const { error: e2 } = banner ? await supabase.from('banners').update(row).eq('id', banner.id) : await supabase.from('banners').insert({ ...row, sort_order: next });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(banner ? 'Banner saved' : 'Banner is in the app');
    onSaved();
  }

  return (
    <Modal title={banner ? 'Edit banner' : 'New banner'} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <div style={{ borderRadius: 14, minHeight: 104, padding: 16, color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', background: f.image ? `center/cover url("${f.image}")` : `linear-gradient(120deg, ${f.from}, ${f.to})` }}>
          <strong style={{ fontSize: 17 }}>{f.title || 'What the banner says'}</strong><span>{f.subtitle}</span>
        </div>
        <label className="field">Title<input value={f.title} onChange={(e) => put({ title: e.target.value })} /></label>
        <label className="field">Second line (optional)<input value={f.subtitle} onChange={(e) => put({ subtitle: e.target.value })} /></label>
        <div className="row">
          <Upload folder="banners" accept="image/*" label={f.image ? 'Change picture' : 'Use a picture'} onUploaded={(image) => put({ image })} />
          {f.image ? <button type="button" className="btn ghost small" onClick={() => put({ image: '' })}>Remove picture</button> : (
            <><label className="muted">or colours <input type="color" className="inline" aria-label="First colour" style={{ width: 46 }} value={f.from} onChange={(e) => put({ from: e.target.value })} /></label><input type="color" className="inline" aria-label="Second colour" style={{ width: 46 }} value={f.to} onChange={(e) => put({ to: e.target.value })} /></>
          )}
        </div>
        <div className="row">
          <label className="field grow">When tapped<select value={f.type} onChange={(e) => put({ type: e.target.value as Banner['link_type'], link: '' })}><option value="none">Nothing happens</option><option value="screen">Open a page in the app</option><option value="url">Open a web link</option></select></label>
          {f.type === 'screen' && <label className="field grow">Page<select value={f.link} onChange={(e) => put({ link: e.target.value })}><option value="">Pick a page</option>{SCREENS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          {f.type === 'url' && <label className="field grow">Web link<input type="url" placeholder="https://" value={f.link} onChange={(e) => put({ link: e.target.value })} /></label>}
        </div>
        <EditorFoot error={error} busy={busy} action={banner ? 'Save banner' : 'Add banner'} onRemove={banner ? () => onRemove(banner) : undefined} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ---------- member stories ---------- */

function Stories() {
  const list = useList<Story>('transformation_stories', 'sort_order');
  const [open, setOpen] = useState<Story | 'new' | null>(null);
  return (
    <section className="card">
      <div className="card-head"><h2>Member stories</h2><span className="muted">On Discover and on the Plans page. Only people who agreed in writing.</span><div className="spacer" /><button className="btn small" onClick={() => setOpen('new')}><Icon name="plus" size={14} />New story</button></div>
      {list.error && <div className="error-box">{list.error}</div>}
      {!list.rows ? <Loading /> : list.rows.length === 0 ? <Empty icon="feedback" title="No stories">Get the member's written yes first, then add their story here.</Empty> : (
        <div className="table-scroll"><table>
          <thead><tr><th>Member</th><th>Result</th><th>In the app</th><th /></tr></thead>
          <tbody>
            {list.rows.map((s, i) => (
              <tr key={s.id}>
                <td><div className="person"><span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>{[s.before_url, s.after_url].filter(Boolean).map((u) => <img key={u} src={u!} alt="" style={{ width: 38, height: 50, objectFit: 'cover', borderRadius: 7 }} />)}</span><button className="linklike" onClick={() => setOpen(s)}>{s.name}{s.age != null && `, ${s.age}`}</button></div></td>
                <td>{s.headline}<div className="muted">{s.duration_weeks ? `${s.duration_weeks} weeks` : ''}</div></td>
                <td><Switch label={`Show ${s.name}'s story`} on={s.active} onChange={(active) => list.change(s.id, { active }, active ? 'Story is showing' : 'Story is hidden')} /></td>
                <td><div className="row-actions"><Order i={i} n={list.rows!.length} name={s.name} move={list.move} /><button className="btn ghost small" onClick={() => setOpen(s)}>Edit</button></div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {open && <StoryEditor story={open === 'new' ? null : open} next={list.rows?.length ?? 0} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void list.load())} onRemove={async (s) => (await list.remove(s.id, `${s.name}'s story`, 'Story deleted')) && setOpen(null)} />}
    </section>
  );
}

function StoryEditor({ story, next, onClose, onSaved, onRemove }: { story: Story | null; next: number; onClose: () => void; onSaved: () => void; onRemove: (s: Story) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: story?.name ?? '', age: story?.age != null ? String(story.age) : '', headline: story?.headline ?? '', quote: story?.quote ?? '', before: story?.before_url ?? '', after: story?.after_url ?? '', weeks: story?.duration_weeks != null ? String(story.duration_weeks) : '', agreed: !!story });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const whole = (v: string) => (v.trim() === '' ? null : /^\d+$/.test(v.trim()) ? Number(v) : NaN);
    const [age, weeks] = [whole(f.age), whole(f.weeks)];
    if (!f.name.trim()) return setError('Enter the member\'s first name');
    if (!f.headline.trim()) return setError('Write the result, like "Lost 18 kg in 6 months"');
    if (!f.before) return setError('Upload a photo');
    if (Number.isNaN(age) || Number.isNaN(weeks)) return setError('Age and weeks should be whole numbers');
    if (!f.agreed) return setError('Tick the box once the member has agreed in writing');
    const row = { name: f.name.trim(), age, headline: f.headline.trim(), quote: f.quote.trim() || null, before_url: f.before, after_url: f.after || null, duration_weeks: weeks };
    setBusy(true);
    const { error: e2 } = story ? await supabase.from('transformation_stories').update(row).eq('id', story.id) : await supabase.from('transformation_stories').insert({ ...row, sort_order: next });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(story ? 'Story saved' : 'Story is in the app');
    onSaved();
  }
  const photo = (k: 'before' | 'after', label: string) => (
    <div className="stack" style={{ width: 170 }}>
      <div className="pic photo"><span className="plate" style={{ aspectRatio: '3 / 4' }}>{f[k] ? <img src={f[k]} alt="" /> : label}</span></div>
      <div className="row"><Upload folder="stories" accept="image/*" label={f[k] ? 'Change' : 'Upload'} onUploaded={(u) => put({ [k]: u })} />{f[k] && <button type="button" className="btn ghost small" onClick={() => put({ [k]: '' })}>Remove</button>}</div>
    </div>
  );

  return (
    <Modal title={story ? 'Edit story' : 'New story'} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <div className="row" style={{ gap: 16 }}>{photo('before', 'Photo, or before')}{photo('after', 'After (optional)')}</div>
        <div className="row">
          <label className="field grow">First name<input value={f.name} onChange={(e) => put({ name: e.target.value })} /></label>
          <label className="field" style={{ width: 110 }}>Age<input inputMode="numeric" value={f.age} onChange={(e) => put({ age: e.target.value })} /></label>
          <label className="field" style={{ width: 110 }}>Weeks taken<input inputMode="numeric" value={f.weeks} onChange={(e) => put({ weeks: e.target.value })} /></label>
        </div>
        <label className="field">Result<input value={f.headline} placeholder="Lost 18 kg in 6 months" onChange={(e) => put({ headline: e.target.value })} /></label>
        <label className="field">In their own words (optional)<textarea rows={3} value={f.quote} onChange={(e) => put({ quote: e.target.value })} /></label>
        <label><input type="checkbox" checked={f.agreed} onChange={(e) => put({ agreed: e.target.checked })} />This member agreed in writing to show their photos</label>
        <EditorFoot error={error} busy={busy} action={story ? 'Save story' : 'Add story'} onRemove={story ? () => onRemove(story) : undefined} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ---------- videos ---------- */

const VIDEO_KIND: Record<Video['category'], string> = { tutorial: 'How-to', workout: 'Workout', diet: 'Diet', motivation: 'Motivation' };
const thumb = (url: string) => {
  const id = youtubeIdFrom(url);
  return id ? <img src={`https://img.youtube.com/vi/${id}/default.jpg`} alt="" style={{ width: 72, borderRadius: 7, flex: 'none' }} /> : null;
};

function Videos() {
  const list = useList<Video>('videos', 'created_at', false);
  const [open, setOpen] = useState<Video | 'new' | null>(null);
  return (
    <section className="card">
      <div className="card-head"><h2>Videos</h2><span className="muted">YouTube links, unlisted ones too. They play inside the app.</span><div className="spacer" /><button className="btn small" onClick={() => setOpen('new')}><Icon name="plus" size={14} />New video</button></div>
      {list.error && <div className="error-box">{list.error}</div>}
      {!list.rows ? <Loading /> : list.rows.length === 0 ? <Empty icon="app" title="No videos yet">The Videos page in the app is empty until you add one.</Empty> : (
        <div className="table-scroll"><table>
          <thead><tr><th>Video</th><th>Kind</th><th>Added</th><th>In the app</th><th /></tr></thead>
          <tbody>
            {list.rows.map((v) => (
              <tr key={v.id}>
                <td><div className="person">{thumb(v.youtube_url)}<button className="linklike" onClick={() => setOpen(v)}>{v.title}</button></div></td>
                <td className="muted">{VIDEO_KIND[v.category] ?? v.category}</td><td className="muted">{day(v.created_at)}</td>
                <td><Switch label={`Show ${v.title}`} on={v.published} onChange={(published) => list.change(v.id, { published }, published ? 'Video is showing' : 'Video is hidden')} /></td>
                <td><div className="row-actions"><button className="btn ghost small" onClick={() => setOpen(v)}>Edit</button></div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {open && <VideoEditor video={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void list.load())} onRemove={async (v) => (await list.remove(v.id, `"${v.title}"`, 'Video deleted')) && setOpen(null)} />}
    </section>
  );
}

function VideoEditor({ video, onClose, onSaved, onRemove }: { video: Video | null; onClose: () => void; onSaved: () => void; onRemove: (v: Video) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: video?.title ?? '', url: video?.youtube_url ?? '', category: video?.category ?? ('workout' as Video['category']), description: video?.description ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return setError('Give the video a title');
    if (!youtubeIdFrom(f.url)) return setError('That isn\'t a YouTube link');
    const row = { title: f.title.trim(), youtube_url: f.url.trim(), category: f.category, description: f.description.trim() || null };
    setBusy(true);
    const { error: e2 } = video ? await supabase.from('videos').update(row).eq('id', video.id) : await supabase.from('videos').insert(row);
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(video ? 'Video saved' : 'Video is in the app');
    onSaved();
  }
  return (
    <Modal title={video ? 'Edit video' : 'New video'} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <div className="row" style={{ flexWrap: 'nowrap' }}>{thumb(f.url)}<label className="field" style={{ flex: 1 }}>YouTube link<input value={f.url} placeholder="https://youtu.be/" onChange={(e) => put({ url: e.target.value })} /></label></div>
        <div className="row">
          <label className="field grow">Title<input value={f.title} onChange={(e) => put({ title: e.target.value })} /></label>
          <label className="field" style={{ minWidth: 150 }}>Kind<select value={f.category} onChange={(e) => put({ category: e.target.value as Video['category'] })}>{Object.entries(VIDEO_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <label className="field">What it covers (optional)<textarea rows={3} value={f.description} onChange={(e) => put({ description: e.target.value })} /></label>
        <EditorFoot error={error} busy={busy} action={video ? 'Save video' : 'Add video'} onRemove={video ? () => onRemove(video) : undefined} onClose={onClose} />
      </form>
    </Modal>
  );
}

/* ---------- first-time tips ---------- */

// The sheet a member sees the first time they open each feature. The app has
// built-in text; what is saved here replaces it, and a YouTube link adds a
// clip. Keys must match app/src/lib/tutorials.ts.
const FEATURES: [string, string][] = [
  ['food_snap', 'Photo of a meal'], ['nutrition', 'Nutrition'], ['water', 'Water'], ['energy', 'Energy (BMR and TDEE)'], ['workout_session', 'Workout session'],
  ['form_check', 'Form check'], ['challenges', 'Challenges'], ['steps', 'Steps and walking'], ['lab_reports', 'Blood reports'], ['aasha', 'Chat with Aasha'],
];
type Tip = { feature_key: string; title: string; youtube_url: string | null; steps: string[]; active: boolean };

function Tutorials() {
  const [rows, setRows] = useState<Map<string, Tip> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('feature_tutorials').select('*');
    setError(e?.message ?? null);
    setRows(new Map(((data as Tip[]) ?? []).map((r) => [r.feature_key, r])));
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <section className="card">
      <div className="card-head"><h2>First-time tips</h2><span className="muted">What a member sees the first time they open each feature</span></div>
      {error && <div className="error-box">{error}</div>}
      {!rows ? <Loading rows={8} /> : (
        <div className="table-scroll"><table>
          <thead><tr><th>Feature</th><th>Tip</th><th>Video</th><th /></tr></thead>
          <tbody>
            {FEATURES.map(([key, label]) => {
              const r = rows.get(key);
              return (
                <tr key={key}>
                  <td><strong>{label}</strong></td>
                  <td className="muted">{r ? r.title : 'The app\'s own text'}{r && !r.active && <span className="badge warn" style={{ marginLeft: 8 }}>Off</span>}</td>
                  <td>{(r?.youtube_url && thumb(r.youtube_url)) || <span className="muted">None</span>}</td>
                  <td><div className="row-actions"><button className="btn ghost small" onClick={() => setOpen(key)}>Edit</button></div></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
      {open && <TipEditor featureKey={open} label={FEATURES.find((x) => x[0] === open)![1]} row={rows?.get(open)} onClose={() => setOpen(null)} onSaved={() => (setOpen(null), void load())} />}
    </section>
  );
}

function TipEditor({ featureKey, label, row, onClose, onSaved }: { featureKey: string; label: string; row?: Tip; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ title: row?.title ?? '', url: row?.youtube_url ?? '', steps: (row?.steps ?? []).join('\n'), active: row?.active ?? true });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF((x) => ({ ...x, ...p })), setError(null));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const steps = f.steps.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!f.title.trim()) return setError('Give the tip a title');
    if (f.url.trim() && !youtubeIdFrom(f.url)) return setError('That isn\'t a YouTube link');
    if (!steps.length) return setError('Write at least one step');
    setBusy(true);
    const { error: e2 } = await supabase.from('feature_tutorials').upsert({ feature_key: featureKey, title: f.title.trim(), youtube_url: f.url.trim() || null, steps, active: f.active, updated_at: new Date().toISOString() }, { onConflict: 'feature_key' });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast('Tip saved');
    onSaved();
  }
  return (
    <Modal title={`Tip for ${label}`} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <label className="field">Title<input value={f.title} onChange={(e) => put({ title: e.target.value })} /></label>
        <label className="field">Steps, one per line (2 to 4 work best)<textarea rows={5} value={f.steps} onChange={(e) => put({ steps: e.target.value })} /></label>
        <label className="field">YouTube link to a short clip (optional)<input value={f.url} placeholder="https://youtu.be/" onChange={(e) => put({ url: e.target.value })} /></label>
        <label><input type="checkbox" checked={f.active} onChange={(e) => put({ active: e.target.checked })} />Show this tip</label>
        <EditorFoot error={error} busy={busy} action="Save tip" onClose={onClose} />
      </form>
    </Modal>
  );
}
