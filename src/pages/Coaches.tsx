import { useEffect, useMemo, useState } from 'react';
import { supabase, adminOp } from '../supabase';
import { Profile } from '../types';
import { AddUser } from '../components/AddUser';
import { Upload } from '../components/Upload';
import { useDirectory } from '../lib/directory';
import { fetchAll } from '../lib/fetchAll';
import { ago, count, day, waited } from '../lib/format';
import { href } from '../lib/router';
import { Avatar, Empty, Loading, Modal, PageHead, Tabs, useConfirm, useToast } from '../ui/kit';

type Msg = { coach_id: string; client_id: string; sender_id: string; created_at: string };
type Lead = { id: string; coach_id: string; name: string; phone: string | null; email: string | null; source: string | null; status: string; notes: string | null; created_at: string };
const DAYS = 30;

export function Coaches() {
  const dir = useDirectory();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'coaches' | 'leads'>('coaches');
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);

  useEffect(() => {
    const since = new Date(Date.now() - DAYS * 86400000).toISOString();
    fetchAll<Msg>((a, b) => supabase.from('coach_messages').select('coach_id, client_id, sender_id, created_at').gte('created_at', since).order('created_at').order('id').range(a, b)).then(setMsgs, (e: Error) => (toast(e.message, 'error'), setMsgs([])));
    supabase.from('leads').select('id, coach_id, name, phone, email, source, status, notes, created_at').order('created_at', { ascending: false }).limit(500).then(({ data }) => setLeads((data as Lead[]) ?? []));
  }, [toast]);

  // How long members wait: from their first unanswered message to the coach's next one.
  const reply = useMemo(() => {
    const open = new Map<string, number>();
    const out = new Map<string, { waits: number[]; open: number }>();
    for (const m of msgs ?? []) {
      const key = `${m.coach_id}:${m.client_id}`;
      const c = out.get(m.coach_id) ?? { waits: [], open: 0 };
      out.set(m.coach_id, c);
      const at = new Date(m.created_at).getTime();
      if (m.sender_id === m.client_id) {
        if (!open.has(key)) open.set(key, at);
      } else if (open.has(key)) {
        c.waits.push((at - open.get(key)!) / 3600000);
        open.delete(key);
      }
    }
    for (const key of open.keys()) out.get(key.split(':')[0])!.open++;
    return out;
  }, [msgs]);
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];

  async function remove(c: Profile) {
    const n = dir.links.filter((l) => l.coach_id === c.id).length;
    const yes = await confirm({ title: `Delete ${dir.nameOf(c.id)}?`, body: n ? `${count(n, 'member')} will be left without a coach. The members themselves stay.` : 'Their account is erased.', action: 'Delete coach', danger: true });
    if (!yes) return;
    const res = await adminOp({ action: 'delete_user', user_id: c.id });
    if (res.error) return toast(res.error, 'error');
    toast('Coach deleted');
    await dir.reload();
  }

  return (
    <>
      <PageHead title="Coaches"><button className="btn" onClick={() => setAdding(true)}>Add coach</button></PageHead>
      {adding && <AddUser role="coach" onClose={() => setAdding(false)} onDone={() => (setAdding(false), void dir.reload())} />}
      {editing && <CoachEditor coach={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), void dir.reload())} />}
      <Tabs value={tab} onChange={setTab} items={[{ key: 'coaches', label: 'Coaches', count: dir.coaches.length }, { key: 'leads', label: 'Their leads', count: leads?.length }]} />
      <section className="card">
        {tab === 'coaches' ? (
          dir.loading ? <Loading /> : dir.coaches.length === 0 ? <Empty icon="coaches" title="No coaches yet" /> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Coach</th><th className="r">Members</th><th className="r">Paying</th><th>Usually answers in</th><th>Waiting for an answer</th>{dir.activity && <th>Last in app</th>}<th /></tr></thead>
              <tbody>{dir.coaches.map((c) => {
                const mine = dir.links.filter((l) => l.coach_id === c.id);
                const r = reply.get(c.id);
                return (
                  <tr key={c.id}>
                    <td><div className="person"><Avatar p={c} /><div><a className="linklike" style={{ textDecoration: 'none' }} href={href('members', c.id)}>{dir.nameOf(c.id)}</a><div className="muted">{dir.emails.get(c.id) ?? c.phone ?? `Since ${day(c.created_at)}`}</div></div></div></td>
                    <td className="r num">{mine.length}</td>
                    <td className="r num">{mine.filter((l) => (dir.byId.get(l.client_id)?.plan ?? 'free') !== 'free').length}</td>
                    <td className="muted">{!msgs ? '…' : r?.waits.length ? waited(median(r.waits)) : `No replies in ${DAYS} days`}</td>
                    <td>{r?.open ? <span className="badge warn">{count(r.open, 'member')}</span> : <span className="muted">Nobody</span>}</td>
                    {dir.activity && <td className="muted">{ago(dir.activity.get(c.id)?.lastSeen)}</td>}
                    <td><div className="row-actions"><button className="btn ghost small" onClick={() => setEditing(c)}>Edit profile</button><button className="btn danger small" onClick={() => remove(c)}>Delete</button></div></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )
        ) : !leads ? <Loading /> : leads.length === 0 ? <Empty icon="coaches" title="No leads yet">Coaches add people they are talking to in the coach app.</Empty> : (
          <div className="table-scroll"><table>
            <thead><tr><th>Name</th><th>Coach</th><th>Contact</th><th>From</th><th>State</th><th>Added</th></tr></thead>
            <tbody>{leads.map((l) => <tr key={l.id}><td><strong>{l.name}</strong>{l.notes && <div className="muted cell-ellipsis" title={l.notes}>{l.notes}</div>}</td><td>{dir.nameOf(l.coach_id)}</td><td className="muted">{l.phone ?? l.email ?? 'None'}</td><td className="muted">{l.source}</td><td><span className="badge dim">{l.status[0].toUpperCase() + l.status.slice(1)}</span></td><td className="muted">{day(l.created_at)}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

/** Photo and a short intro, shown to the coach's members in the app. */
function CoachEditor({ coach, onClose, onSaved }: { coach: Profile; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [avatar, setAvatar] = useState(coach.avatar_url ?? '');
  const [bio, setBio] = useState(coach.bio ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const { error } = await supabase.from('profiles').update({ avatar_url: avatar || null, bio: bio.trim() || null }).eq('id', coach.id);
    setBusy(false);
    if (error) return toast(error.message, 'error');
    toast('Coach profile saved');
    onSaved();
  }

  return (
    <Modal title="Coach profile" onClose={onClose} slim>
      <div className="stack" style={{ gap: 14 }}>
        <div className="row">
          <Avatar p={{ ...coach, avatar_url: avatar || null }} size={84} />
          <Upload folder="coaches" accept="image/*" label={avatar ? 'Change photo' : 'Upload photo'} onUploaded={setAvatar} />
          {avatar && <button type="button" className="btn ghost small" onClick={() => setAvatar('')}>Remove</button>}
        </div>
        <label className="field">Intro, shown to their members<textarea rows={5} maxLength={600} value={bio} onChange={(e) => setBio(e.target.value)} /></label>
        <div className="row"><span className="muted num">{bio.length} of 600</span><div className="spacer" /><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save profile'}</button></div>
      </div>
    </Modal>
  );
}
