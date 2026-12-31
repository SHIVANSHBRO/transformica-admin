import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabase';
import { useDirectory } from '../lib/directory';
import { ago, dayTime, hoursSince, waited } from '../lib/format';
import { useQueue } from '../lib/queue';
import { go, href, useRoute } from '../lib/router';
import { Icon } from '../ui/Icon';
import { Chips, Empty, Loading, PageHead } from '../ui/kit';

// Every coach and member conversation, and the ability to step in and reply.
// Reading comes from coach_messages_select_admin (0040), writing from
// coach_messages_insert_admin (0068): the panel uses the admin's own session.
//
// A reply is sent AS THE COACH: sender_id is the coach's id and nothing records
// that an admin wrote it, so the member sees an ordinary message from their
// coach. Deliberate product decision; the reply box says so.

type Message = {
  id: string; coach_id: string; client_id: string; sender_id: string; body: string; kind: 'text' | 'voice' | 'image' | 'form_clip';
  media_path: string | null; duration_sec: number | null; created_at: string; read_at: string | null;
};
type Thread = { key: string; coachId: string; clientId: string; last: Message; waiting: boolean };

const SCAN = 2000; // enough to surface every active conversation without paging
const LIMIT = 500;
const BUCKET = { voice: 'voice-notes', image: 'chat-images', form_clip: 'form-clips' } as const;
const preview = (m: Message) => (m.kind === 'voice' ? 'Voice note' : m.kind === 'image' ? 'Photo' : m.kind === 'form_clip' ? 'Form clip' : m.body);

export function Chats() {
  const dir = useDirectory();
  const route = useRoute();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'waiting'>('all');

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('coach_messages').select('*').order('created_at', { ascending: false }).limit(SCAN);
    setError(e?.message ?? null);
    const by = new Map<string, Thread>();
    for (const m of (data as Message[]) ?? []) {
      const key = `${m.coach_id}:${m.client_id}`;
      // Newest first, so the first one seen is the last word.
      if (!by.has(key)) by.set(key, { key, coachId: m.coach_id, clientId: m.client_id, last: m, waiting: m.sender_id === m.client_id });
    }
    setThreads([...by.values()]);
  }, []);
  useEffect(() => void load(), [load]);

  const words = q.trim().toLowerCase();
  const list = useMemo(
    () => (threads ?? []).filter((t) => (filter === 'all' || t.waiting) && (!words || `${dir.nameOf(t.coachId)} ${dir.nameOf(t.clientId)} ${t.last.body}`.toLowerCase().includes(words))),
    [threads, filter, words, dir]
  );
  const open = threads?.find((t) => t.key === route.id) ?? null;

  return (
    <>
      <PageHead title="Chats" sub="Every conversation between a coach and a member"><button className="btn ghost" onClick={load}>Refresh</button></PageHead>
      {error && <div className="error-box" style={{ marginBottom: 16 }}>The chats didn't load: {error}</div>}
      <div className="row" style={{ marginBottom: 14 }}>
        <input type="search" className="grow" style={{ maxWidth: 340 }} aria-label="Search chats" placeholder="Search a name or a message" value={q} onChange={(e) => setQ(e.target.value)} />
        <Chips value={filter} onChange={setFilter} items={[{ key: 'all', label: 'All', count: threads?.length }, { key: 'waiting', label: 'Waiting for a reply', count: threads?.filter((t) => t.waiting).length }]} />
      </div>
      <div className={`inbox${open ? ' reading' : ''}`}>
        <div className="inbox-list">
          {!threads ? <div style={{ padding: 16 }}><Loading rows={7} /></div> : list.length === 0 ? <Empty icon="chats" title={threads.length ? 'No chat matches' : 'No messages yet'} /> : list.map((t) => (
            <button key={t.key} className={`inbox-item${open?.key === t.key ? ' on' : ''}`} aria-current={open?.key === t.key} onClick={() => go('chats', t.key)}>
              <div className="top"><b>{dir.nameOf(t.clientId)}</b><span className="muted">{ago(t.last.created_at)}</span></div>
              <div className="say">{t.last.sender_id === t.coachId ? 'Coach: ' : ''}{preview(t.last)}</div>
              <div className="row" style={{ gap: 6, marginTop: 3 }}><span className="muted">With {dir.nameOf(t.coachId)}</span>{t.waiting && <span className={`badge ${hoursSince(t.last.created_at) >= 24 ? 'bad' : 'warn'}`}>Waiting {waited(hoursSince(t.last.created_at)).toLowerCase()}</span>}</div>
            </button>
          ))}
        </div>
        {open ? <ThreadView key={open.key} thread={open} onSent={load} /> : <div className="thread"><Empty icon="chats" title="Pick a conversation">You can read it here and answer for the coach.</Empty></div>}
      </div>
    </>
  );
}

function ThreadView({ thread, onSent }: { thread: Thread; onSent: () => Promise<void> }) {
  const dir = useDirectory();
  const queue = useQueue();
  const coach = dir.nameOf(thread.coachId);
  const member = dir.nameOf(thread.clientId);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [media, setMedia] = useState<Record<string, string | null>>({});
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let gone = false;
    supabase.from('coach_messages').select('*').eq('coach_id', thread.coachId).eq('client_id', thread.clientId).order('created_at', { ascending: false }).limit(LIMIT).then(({ data, error: e }) => {
      if (gone) return;
      if (e) setError(e.message);
      else setMessages(((data as Message[]) ?? []).slice().reverse());
    });
    return () => void (gone = true);
  }, [thread.coachId, thread.clientId]);

  // Private files need a short-lived link each, asked for once per kind.
  useEffect(() => {
    if (!messages) return;
    let gone = false;
    void (async () => {
      const next: Record<string, string | null> = {};
      for (const kind of ['voice', 'image', 'form_clip'] as const) {
        const paths = messages.filter((m) => m.kind === kind && m.media_path && !(m.media_path in media)).map((m) => m.media_path!);
        if (!paths.length) continue;
        const { data } = await supabase.storage.from(BUCKET[kind]).createSignedUrls(paths, 3600);
        paths.forEach((p) => (next[p] = data?.find((s) => s.path === p)?.signedUrl || null));
      }
      if (!gone && Object.keys(next).length) setMedia((m) => ({ ...m, ...next }));
    })();
    box.current?.scrollTo({ top: box.current.scrollHeight }); // open at the latest message
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const { data, error: e } = await supabase.from('coach_messages').insert({ coach_id: thread.coachId, client_id: thread.clientId, sender_id: thread.coachId, body, kind: 'text' }).select('*').single();
    setSending(false);
    if (e) return setError(e.message);
    setDraft('');
    setMessages((m) => [...(m ?? []), data as Message]);
    void onSent();
    void queue.reload();
  }

  const file = (m: Message) => {
    const url = m.media_path ? media[m.media_path] : null;
    if (m.media_path && !(m.media_path in media)) return <span className="muted">Loading</span>;
    if (!url) return <span className="muted">{m.kind === 'voice' ? 'This voice note' : m.kind === 'image' ? 'This photo' : 'This clip'} is gone.</span>;
    if (m.kind === 'voice') return <audio controls src={url} style={{ height: 36, maxWidth: '100%', display: 'block' }} />;
    if (m.kind === 'image') return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Shared by ${m.sender_id === thread.coachId ? coach : member}`} style={{ maxWidth: 220, borderRadius: 9, display: 'block' }} /></a>;
    return <video controls muted playsInline preload="metadata" src={url} style={{ width: 220, aspectRatio: '3 / 4', borderRadius: 9, display: 'block', background: '#0c1122' }} />;
  };

  return (
    <div className="thread">
      <div className="thread-head">
        <a className="btn ghost small square only-small" style={{ width: 40 }} href={href('chats')} aria-label="Back to all chats"><Icon name="back" size={17} /></a>
        <div style={{ flex: 1, minWidth: 0 }}><strong>{member}</strong><div className="muted">With {coach}</div></div>
        <a className="btn ghost small" href={href('members', thread.clientId)}>Open member</a>
      </div>
      <div className="chat-scroll" ref={box} tabIndex={0} aria-label="Messages">
        {!messages && !error && <Loading />}
        {messages?.map((m) => {
          const fromCoach = m.sender_id === thread.coachId;
          return (
            <div key={m.id} className={`chat-bubble-row${fromCoach ? ' coach' : ''}`}>
              <div className={`chat-bubble${fromCoach ? ' coach' : ''}`}>
                <div className="chat-meta">{fromCoach ? coach : member}, {dayTime(m.created_at)}{fromCoach && m.read_at ? ', read' : ''}</div>
                {m.kind === 'text' ? m.body : <>{file(m)}{m.kind !== 'voice' && m.body && !/^📷/.test(m.body) && <div style={{ marginTop: 6 }}>{m.body}</div>}</>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="thread-foot">
        {error && <div className="error-box" style={{ marginBottom: 9 }}>{error}</div>}
        <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
          <textarea rows={2} aria-label={`Reply as ${coach}`} placeholder={`Reply as ${coach}`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void send())} />
          <button className="btn" onClick={send} disabled={!draft.trim() || sending}>{sending ? 'Sending' : 'Send'}</button>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>{member} sees this as a message from {coach}.</p>
      </div>
    </div>
  );
}
