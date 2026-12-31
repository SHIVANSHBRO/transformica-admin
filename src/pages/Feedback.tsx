import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { FeedbackRow } from '../types';
import { useDirectory } from '../lib/directory';
import { dayTime, whatsapp } from '../lib/format';
import { href } from '../lib/router';
import { Avatar, Chips, Empty, Loading, PageHead } from '../ui/kit';

const words = (key: string) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function Feedback() {
  const dir = useDirectory();
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'general' | 'weekly'>('all');

  useEffect(() => {
    supabase.from('feedback').select('*').order('created_at', { ascending: false }).limit(500).then(({ data, error: e }) => {
      setError(e?.message ?? null);
      setRows((data as FeedbackRow[]) ?? []);
    });
  }, []);
  const of = (k: 'general' | 'weekly') => (rows ?? []).filter((r) => r.kind === k).length;
  const shown = (rows ?? []).filter((r) => filter === 'all' || r.kind === filter);

  return (
    <>
      <PageHead title="Feedback" sub="What members write in the app, and their weekly answers" />
      <div style={{ marginBottom: 16 }}><Chips value={filter} onChange={setFilter} items={[{ key: 'all', label: 'All', count: rows?.length }, { key: 'general', label: 'Written', count: of('general') }, { key: 'weekly', label: 'Weekly answers', count: of('weekly') }]} /></div>
      <section className="card">
        {error ? <div className="error-box">{error}</div> : !rows ? <Loading /> : shown.length === 0 ? <Empty icon="feedback" title="Nothing here yet" /> : (
          <ul className="notes">
            {shown.map((r) => {
              const p = dir.byId.get(r.user_id);
              const wa = whatsapp(p?.phone);
              const suggestion = r.answers?.suggestion;
              return (
                <li key={r.id} style={{ display: 'flex', gap: 12 }}>
                  {p && <Avatar p={p} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}><a className="linklike" style={{ textDecoration: 'none' }} href={href('members', r.user_id)}>{dir.nameOf(r.user_id)}</a><span className="muted">{dayTime(r.created_at)}</span>{r.kind === 'weekly' && <span className="badge dim">Weekly</span>}</div>
                    {(r.message || suggestion) && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 3, maxWidth: '72ch' }}>{r.message || suggestion}</p>}
                    {r.answers && <div className="muted" style={{ marginTop: 3 }}>{Object.entries(r.answers).filter(([k, v]) => k !== 'suggestion' && v).map(([k, v]) => `${words(k)}: ${v}`).join(' · ')}</div>}
                  </div>
                  {wa && r.kind === 'general' && <a className="btn ghost small" style={{ alignSelf: 'flex-start' }} href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
