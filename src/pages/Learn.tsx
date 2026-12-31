import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { count } from '../lib/format';
import { Icon } from '../ui/Icon';
import { Chips, Empty, Figures, Loading, Modal, PageHead, Switch, Tabs, useConfirm, useToast } from '../ui/kit';

/**
 * Learn (0085+): edit the self-study content members read in the app: modules,
 * articles and the quiz bank, without a migration or a release build.
 *
 * Article bodies are a JSON list of typed blocks. The rules below MUST match
 * supabase/seed/learn/blocks.js and the member app's ArticleBlocks renderer
 * (this repo can't import either). An unknown block type or widget key is
 * rejected here because the app would silently render it as nothing.
 */

// track: 'training' | 'nutrition' | 'lifestyle', added by 0096.
type Module = { id: string; slug: string; title: string; subtitle: string | null; accent: string; order_index: number; published: boolean; track?: string | null };

const TRACK_LABEL: Record<string, string> = { training: 'Train', nutrition: 'Eat', lifestyle: 'Live' };
type ArticleMeta = { id: string; module_id: string; slug: string; title: string; summary: string | null; read_minutes: number; order_index: number; published: boolean };
type Question = {
  id: string;
  module_id: string;
  article_id: string | null;
  slug: string;
  prompt: string;
  options: string[];
  correct_index: number;
  explanation: string;
  in_final: boolean;
  order_index: number;
  published: boolean;
};

const BLOCK_TYPES = ['p', 'h', 'list', 'callout', 'stat', 'table', 'compare', 'check', 'widget', 'cta', 'bottomline', 'sources'];
const TONES = ['tip', 'myth', 'science', 'warn'];
const WIDGETS = [
  'motor-units', 'force-velocity', 'volume-curve', 'rir-trainer', 'deload-check', 'split-picker', 'rm-converter',
  'protein-target', 'deficit-planner', 'scale-smoother', 'caffeine-clock',
];

const BLOCK_HELP = `Block types (one object per block, in reading order):
{"t":"p","text":"Paragraph. **bold** works."}
{"t":"h","text":"Subheading"}
{"t":"list","items":["one","two"],"ordered":false}
{"t":"callout","tone":"tip|myth|science|warn","title":"optional","text":"..."}
{"t":"stat","value":"10 to 20","label":"what the number means"}
{"t":"table","head":["A","B"],"rows":[["1","2"]],"caption":"optional"}
{"t":"compare","left":{"title":"..","items":[".."]},"right":{"title":"..","items":[".."]}}
{"t":"check","q":"Question?","options":["a","b","c"],"answer":1,"why":"Explanation"}
{"t":"widget","key":"${WIDGETS.join('|')}"}
{"t":"cta","label":"Button text","to":"workouts|final|article:<slug>"}
{"t":"bottomline","text":"The one-line takeaway (end every article on one)"}
{"t":"sources","items":["Author A et al. (Year). Journal. What it found."]}   (optional, after the bottom line, last)`;

/** Returns a list of problems; empty means the body is safe to publish. */
function validateBody(raw: string, slugs: Set<string>): { blocks: unknown[] | null; problems: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { blocks: null, problems: [`Not valid JSON: ${(e as Error).message}`] };
  }
  if (!Array.isArray(parsed)) return { blocks: null, problems: ['The body must be a JSON list: [ ... ]'] };
  const problems: string[] = [];
  parsed.forEach((b: any, i) => {
    const at = `Block ${i + 1}`;
    if (!b || typeof b !== 'object') return problems.push(`${at}: not an object`);
    if (!BLOCK_TYPES.includes(b.t)) return problems.push(`${at}: unknown type "${b.t}"`);
    const needText = ['p', 'h', 'bottomline', 'callout'];
    if (needText.includes(b.t) && typeof b.text !== 'string') problems.push(`${at}: needs "text"`);
    if (b.t === 'callout' && !TONES.includes(b.tone)) problems.push(`${at}: tone must be ${TONES.join(', ')}`);
    if (b.t === 'list' && !Array.isArray(b.items)) problems.push(`${at}: needs "items"`);
    if (b.t === 'table') {
      if (!Array.isArray(b.head) || !Array.isArray(b.rows)) problems.push(`${at}: needs "head" and "rows"`);
      else b.rows.forEach((r: unknown[], k: number) => Array.isArray(r) && r.length !== b.head.length && problems.push(`${at}: row ${k + 1} has ${r.length} cells, header has ${b.head.length}`));
    }
    if (b.t === 'check') {
      if (!Array.isArray(b.options) || b.options.length < 2) problems.push(`${at}: needs 2+ options`);
      else if (!(Number.isInteger(b.answer) && b.answer >= 0 && b.answer < b.options.length)) problems.push(`${at}: "answer" must be an option index (0-based)`);
      if (!b.why) problems.push(`${at}: needs "why"`);
    }
    if (b.t === 'widget' && !WIDGETS.includes(b.key)) problems.push(`${at}: unknown widget "${b.key}"`);
    if (b.t === 'sources') {
      if (!Array.isArray(b.items) || b.items.length === 0 || b.items.some((x: unknown) => typeof x !== 'string' || !String(x).trim()))
        problems.push(`${at}: "items" must be a list of source lines`);
      if (i !== parsed.length - 1) problems.push(`${at}: sources must be the last block`);
    }
    if (b.t === 'cta') {
      const to = String(b.to ?? '');
      const ok = to === 'workouts' || to === 'final' || (to.startsWith('article:') && slugs.has(to.slice(8)));
      if (!ok) problems.push(`${at}: link "${to}" does not resolve`);
    }
  });
  return { blocks: parsed, problems };
}

async function me(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

// The app's own accent names (learn_modules.accent).
const ACCENT: Record<string, string> = { teal: '#0e9aa7', orange: '#f0862e', blue: '#2e5cf6', green: '#17c98f', purple: '#7a5cf0', pink: '#e8508a' };

type Track = 'training' | 'nutrition' | 'lifestyle';

export function Learn() {
  const toast = useToast();
  const [modules, setModules] = useState<Module[] | null>(null);
  const [articles, setArticles] = useState<ArticleMeta[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [stats, setStats] = useState<{ reads: number; sittings: number; finals: number; passed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [track, setTrack] = useState<Track>('training');
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<'articles' | 'quiz'>('articles');
  const [article, setArticle] = useState<{ module: Module; id?: string; next: number } | null>(null);
  const [question, setQuestion] = useState<{ module: Module; row?: Question; next: number } | null>(null);

  const load = useCallback(async () => {
    const [m, a, q, reads, sittings, finals] = await Promise.all([
      supabase.from('learn_modules').select('*').order('order_index'),
      supabase.from('learn_articles').select('id, module_id, slug, title, summary, read_minutes, order_index, published').order('order_index'),
      supabase.from('learn_questions').select('*').order('order_index'),
      supabase.from('learn_progress').select('article_id', { count: 'exact', head: true }),
      supabase.from('learn_quiz_attempts').select('id', { count: 'exact', head: true }),
      supabase.from('learn_quiz_attempts').select('score, total').eq('scope', 'final'),
    ]);
    setError((m.error ?? a.error ?? q.error)?.message ?? null);
    setModules((m.data as Module[]) ?? []);
    setArticles((a.data as ArticleMeta[]) ?? []);
    setQuestions((q.data as Question[]) ?? []);
    const f = (finals.data as { score: number; total: number }[]) ?? [];
    setStats({ reads: reads.count ?? 0, sittings: sittings.count ?? 0, finals: f.length, passed: f.filter((x) => x.total > 0 && x.score / x.total >= 0.7).length });
  }, []);
  useEffect(() => void load(), [load]);

  const slugs = useMemo(() => new Set(articles.map((a) => a.slug)), [articles]);
  const inTrack = (modules ?? []).filter((m) => (m.track ?? 'training') === track);

  async function publish(table: 'learn_modules' | 'learn_articles' | 'learn_questions', id: string, on: boolean, name: string) {
    const { error: e } = await supabase.from(table).update({ published: on, updated_by: await me() }).eq('id', id);
    if (e) return toast(e.message, 'error');
    toast(on ? `${name} is showing` : `${name} is hidden`);
    await load();
  }

  return (
    <>
      <PageHead title="Learn" sub={modules ? `${count(modules.length, 'module')}, ${count(articles.length, 'article')} and ${count(questions.length, 'quiz question')}` : ' '} />
      {error && <div className="error-box" style={{ marginBottom: 16 }}>Learn didn't load: {error}</div>}
      {stats && <Figures items={[{ label: 'Articles read', value: stats.reads.toLocaleString('en-IN') }, { label: 'Quizzes taken', value: stats.sittings.toLocaleString('en-IN') }, { label: 'Final tests taken', value: stats.finals.toLocaleString('en-IN') }, { label: 'Final tests passed', value: stats.finals ? `${Math.round((stats.passed / stats.finals) * 100)}%` : 'None yet' }]} />}
      <Tabs value={track} onChange={(t) => (setTrack(t), setOpen(null))} items={(['training', 'nutrition', 'lifestyle'] as Track[]).map((key) => ({ key, label: TRACK_LABEL[key], count: modules?.filter((m) => (m.track ?? 'training') === key).length }))} />
      {!modules ? <section className="card"><Loading rows={6} /></section> : inTrack.map((m) => {
        const mine = articles.filter((a) => a.module_id === m.id);
        const quiz = questions.filter((q) => q.module_id === m.id);
        const on = open === m.id;
        return (
          <section className="card" key={m.id} style={{ marginBottom: 10, padding: on ? undefined : '12px 18px' }}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <span style={{ width: 8, height: 30, borderRadius: 4, background: ACCENT[m.accent] ?? 'var(--mist)', flex: 'none' }} />
              <div className="row" style={{ flex: 1, minWidth: 0, gap: '2px 10px' }}><h2 style={{ margin: 0 }}><button className="linklike" style={{ fontWeight: 600 }} aria-expanded={on} onClick={() => (setOpen(on ? null : m.id), setView('articles'))}>{m.title}</button></h2>
              <span className="muted">{count(mine.length, 'article')}, {count(quiz.length, 'question')}</span></div>
              {!m.published && <span className="badge warn">Hidden</span>}
              <Switch label={`Show ${m.title}`} on={m.published} onChange={(p) => publish('learn_modules', m.id, p, `"${m.title}"`)} />
            </div>
            {on && (
              <div style={{ marginTop: 12 }}>
                <div className="row" style={{ marginBottom: 6 }}>
                  <Chips value={view} onChange={setView} items={[{ key: 'articles', label: 'Articles', count: mine.length }, { key: 'quiz', label: 'Quiz', count: quiz.length }]} />
                  <div className="spacer" />
                  {view === 'articles' ? <button className="btn small" onClick={() => setArticle({ module: m, next: mine.length })}><Icon name="plus" size={14} />New article</button> : <button className="btn small" onClick={() => setQuestion({ module: m, next: quiz.length })}><Icon name="plus" size={14} />New question</button>}
                </div>
                <div className="table-scroll"><table><tbody>
                  {view === 'articles' ? mine.map((a) => (
                    <tr key={a.id}>
                      <td><button className="linklike" onClick={() => setArticle({ module: m, id: a.id, next: a.order_index })}>{a.title}</button><div className="muted">{a.summary}</div></td>
                      <td className="muted num" style={{ whiteSpace: 'nowrap' }}>{a.read_minutes} min</td>
                      <td style={{ width: 60 }}><Switch label={`Show ${a.title}`} on={a.published} onChange={(p) => publish('learn_articles', a.id, p, `"${a.title}"`)} /></td>
                    </tr>
                  )) : quiz.map((q) => (
                    <tr key={q.id}>
                      <td><button className="linklike" onClick={() => setQuestion({ module: m, row: q, next: q.order_index })}>{q.prompt}</button><div className="muted">Answer: {q.options[q.correct_index]}{q.in_final ? '' : '. Not in the final test.'}</div></td>
                      <td style={{ width: 60 }}><Switch label={`Show "${q.prompt}"`} on={q.published} onChange={(p) => publish('learn_questions', q.id, p, 'The question')} /></td>
                    </tr>
                  ))}
                </tbody></table></div>
                {(view === 'articles' ? mine : quiz).length === 0 && <Empty icon="learn" title={view === 'articles' ? 'No articles yet' : 'No questions yet'} />}
              </div>
            )}
          </section>
        );
      })}
      {article && <ArticleEditor moduleId={article.module.id} articleId={article.id} next={article.next} slugs={slugs} onClose={() => setArticle(null)} onSaved={() => (setArticle(null), void load())} />}
      {question && <QuestionEditor module={question.module} row={question.row} next={question.next} articles={articles.filter((a) => a.module_id === question.module.id)} onClose={() => setQuestion(null)} onSaved={() => (setQuestion(null), void load())} />}
    </>
  );
}

function ArticleEditor({ moduleId, articleId, next, slugs, onClose, onSaved }: { moduleId: string; articleId?: string; next: number; slugs: Set<string>; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(articleId ? null : { slug: '', title: '', summary: '', minutes: '3', published: false, body: JSON.stringify([{ t: 'p', text: '' }, { t: 'bottomline', text: '' }], null, 2) });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!articleId) return;
    supabase.from('learn_articles').select('*').eq('id', articleId).single().then(({ data, error: e }) => {
      if (e || !data) return setError(e?.message ?? 'This article is gone');
      setF({ slug: data.slug, title: data.title, summary: data.summary ?? '', minutes: String(data.read_minutes), published: data.published, body: JSON.stringify(data.body, null, 2) });
    });
  }, [articleId]);
  const body = f?.body ?? '[]';
  const check = useMemo(() => validateBody(body, slugs), [body, slugs]);
  if (!f) return <Modal title="Article" onClose={onClose}>{error ? <div className="error-box">{error}</div> : <Loading />}</Modal>;
  const put = (p: Partial<typeof f>) => (setF({ ...f, ...p }), setError(null));

  async function save() {
    if (!f) return;
    const minutes = Number(f.minutes);
    if (!f.title.trim()) return setError('Give the article a title');
    if (!articleId && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug)) return setError('The short name is lowercase words joined by hyphens, like rest-periods');
    if (!articleId && slugs.has(f.slug)) return setError('Another article already has that short name');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) return setError('Minutes to read should be from 1 to 30');
    if (check.problems.length) return setError('Fix the text first');
    setBusy(true);
    const row = { title: f.title.trim(), summary: f.summary.trim() || null, read_minutes: minutes, published: f.published, body: check.blocks, updated_at: new Date().toISOString(), updated_by: await me() };
    const { error: e } = articleId ? await supabase.from('learn_articles').update(row).eq('id', articleId) : await supabase.from('learn_articles').insert({ ...row, slug: f.slug, module_id: moduleId, order_index: next });
    setBusy(false);
    if (e) return setError(e.message);
    toast(articleId ? 'Article saved' : 'Article added');
    onSaved();
  }

  return (
    <Modal title={articleId ? 'Edit article' : 'New article'} onClose={onClose} className="wide">
      <div className="stack" style={{ gap: 13 }}>
        <div className="row">
          <label className="field grow">Title<input value={f.title} onChange={(e) => put({ title: e.target.value })} /></label>
          {!articleId && <label className="field" style={{ width: 200 }}>Short name<input value={f.slug} placeholder="rest-periods" onChange={(e) => put({ slug: e.target.value.trim() })} /></label>}
          <label className="field" style={{ width: 130 }}>Minutes to read<input inputMode="numeric" value={f.minutes} onChange={(e) => put({ minutes: e.target.value })} /></label>
        </div>
        <label className="field">One line for the list<input value={f.summary} onChange={(e) => put({ summary: e.target.value })} /></label>
        <div className="cols-even">
          <label className="field">Text, as blocks<textarea rows={20} spellCheck={false} value={f.body} onChange={(e) => put({ body: e.target.value })} style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }} /></label>
          <div>
            <div className="fact-label" style={{ fontWeight: 700, marginBottom: 5 }}>How it reads</div>
            <div className="meal-block" style={{ maxHeight: 460, overflowY: 'auto', margin: 0 }}><Preview blocks={check.blocks} /></div>
          </div>
        </div>
        {check.problems.length > 0 && <div className="error-box">{check.problems.slice(0, 6).map((p) => <div key={p}>{p}</div>)}{check.problems.length > 6 && <div>And {check.problems.length - 6} more</div>}</div>}
        <details><summary className="muted" style={{ cursor: 'pointer' }}>The kinds of block you can use</summary><pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{BLOCK_HELP}</pre></details>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          <label><input type="checkbox" checked={f.published} onChange={(e) => put({ published: e.target.checked })} />Show it to members</label>
          <div className="spacer" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || check.problems.length > 0} onClick={save}>{busy ? 'Saving' : 'Save article'}</button>
        </div>
      </div>
    </Modal>
  );
}

/** A plain reading of the article, so a mistake shows before it is saved. The app draws it nicer. */
function Preview({ blocks }: { blocks: unknown[] | null }) {
  if (!blocks) return <p className="muted">Fix the text to see it here.</p>;
  const bold = (s: unknown) => String(s ?? '').split('**').map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));
  const list = (items: unknown, ordered?: boolean) => {
    const rows = (Array.isArray(items) ? items : []).map((x, i) => <li key={i}>{bold(x)}</li>);
    return ordered ? <ol style={{ margin: 0, paddingLeft: 20 }}>{rows}</ol> : <ul style={{ margin: 0, paddingLeft: 20 }}>{rows}</ul>;
  };
  return (
    <div className="stack">
      {blocks.map((raw, i) => {
        const b = (raw ?? {}) as any;
        switch (b.t) {
          case 'p': return <p key={i}>{bold(b.text)}</p>;
          case 'h': return <h3 key={i} style={{ margin: '6px 0 0' }}>{b.text}</h3>;
          case 'list': return <div key={i}>{list(b.items, b.ordered)}</div>;
          case 'callout': return <div key={i} className={b.tone === 'warn' ? 'note-box' : 'ok-box'} style={{ margin: 0 }}>{b.title && <div>{b.title}</div>}<span style={{ fontWeight: 500 }}>{bold(b.text)}</span></div>;
          case 'stat': return <p key={i}><strong style={{ fontSize: 20 }}>{b.value}</strong> {b.label}</p>;
          case 'table': return <table key={i}><thead><tr>{(b.head ?? []).map((h: string) => <th key={h}>{h}</th>)}</tr></thead><tbody>{(b.rows ?? []).map((r: string[], k: number) => <tr key={k}>{(Array.isArray(r) ? r : []).map((x, n) => <td key={n}>{x}</td>)}</tr>)}</tbody></table>;
          case 'compare': return <div key={i} className="row" style={{ alignItems: 'flex-start' }}>{[b.left, b.right].map((s, k) => <div key={k} style={{ flex: 1 }}><strong>{s?.title}</strong>{list(s?.items)}</div>)}</div>;
          case 'check': return <div key={i}><strong>{b.q}</strong>{(Array.isArray(b.options) ? b.options : []).map((o: string, k: number) => <div key={k} style={k === b.answer ? { color: 'var(--green-ink)', fontWeight: 700 } : undefined}>{o}</div>)}<span className="muted">{b.why}</span></div>;
          case 'widget': return <p key={i} className="muted">Tool: {b.key}</p>;
          case 'cta': return <p key={i} style={{ color: 'var(--blue-ink)', fontWeight: 700 }}>{b.label}</p>;
          case 'bottomline': return <p key={i} style={{ borderTop: '1px solid var(--hairline-strong)', paddingTop: 8 }}><strong>{b.text}</strong></p>;
          case 'sources': return <div key={i} className="muted">{list(b.items)}</div>;
          default: return <p key={i} className="muted">Unknown block</p>;
        }
      })}
    </div>
  );
}

function QuestionEditor({ module: m, row, next, articles, onClose, onSaved }: { module: Module; row?: Question; next: number; articles: ArticleMeta[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState({ prompt: row?.prompt ?? '', options: [...(row?.options ?? []), '', '', '', ''].slice(0, Math.max(4, row?.options.length ?? 0)), correct: row?.correct_index ?? 0, why: row?.explanation ?? '', article: row?.article_id ?? '', inFinal: row?.in_final ?? true, published: row?.published ?? true });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (p: Partial<typeof f>) => (setF({ ...f, ...p }), setError(null));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Empty boxes are dropped, so the right answer's place is worked out again.
    const kept = f.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
    const correct = kept.findIndex((x) => x.i === f.correct);
    if (!f.prompt.trim()) return setError('Write the question');
    if (kept.length < 2) return setError('Give at least two answers');
    if (correct < 0) return setError('The answer marked as right is empty');
    if (!f.why.trim()) return setError('Explain the answer. Members read it after they pick.');
    setBusy(true);
    const data = { prompt: f.prompt.trim(), options: kept.map((x) => x.o), correct_index: correct, explanation: f.why.trim(), article_id: f.article || null, in_final: f.inFinal, published: f.published, updated_by: await me() };
    const { error: e2 } = row ? await supabase.from('learn_questions').update(data).eq('id', row.id) : await supabase.from('learn_questions').insert({ ...data, module_id: m.id, slug: `${m.slug}-${Date.now().toString(36)}`, order_index: next });
    setBusy(false);
    if (e2) return setError(e2.message);
    toast(row ? 'Question saved' : 'Question added');
    onSaved();
  }
  async function remove() {
    if (!row || !(await confirm({ title: 'Delete this question?', body: row.prompt, action: 'Delete question', danger: true }))) return;
    const { error: e } = await supabase.from('learn_questions').delete().eq('id', row.id);
    if (e) return setError(e.message);
    toast('Question deleted');
    onSaved();
  }

  return (
    <Modal title={row ? 'Edit question' : `New question for ${m.title}`} onClose={onClose}>
      <form className="stack" style={{ gap: 14 }} onSubmit={save}>
        <label className="field">Question<textarea rows={2} value={f.prompt} onChange={(e) => put({ prompt: e.target.value })} /></label>
        <div>
          <div className="fact-label" style={{ fontWeight: 700 }}>Answers. Pick the right one. Members see them in a random order.</div>
          {f.options.map((o, i) => (
            <div key={i} className="row" style={{ marginTop: 7, flexWrap: 'nowrap', gap: 4 }}>
              <input type="radio" name="right" aria-label={`Answer ${i + 1} is right`} checked={f.correct === i} onChange={() => put({ correct: i })} />
              <input aria-label={`Answer ${i + 1}`} placeholder={i > 1 ? 'Optional' : ''} value={o} onChange={(e) => put({ options: f.options.map((x, k) => (k === i ? e.target.value : x)) })} />
            </div>
          ))}
        </div>
        <label className="field">Why it is right<textarea rows={2} value={f.why} onChange={(e) => put({ why: e.target.value })} /></label>
        <label className="field">Article that teaches it<select value={f.article} onChange={(e) => put({ article: e.target.value })}><option value="">None</option>{articles.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></label>
        <div className="row" style={{ gap: 20 }}><label><input type="checkbox" checked={f.inFinal} onChange={(e) => put({ inFinal: e.target.checked })} />Can come up in the final test</label><label><input type="checkbox" checked={f.published} onChange={(e) => put({ published: e.target.checked })} />Show it to members</label></div>
        {error && <div className="error-box" role="alert">{error}</div>}
        <div className="row">
          {row && <button type="button" className="btn danger" onClick={remove}>Delete</button>}
          <div className="spacer" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? 'Saving' : 'Save question'}</button>
        </div>
      </form>
    </Modal>
  );
}
