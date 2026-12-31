import { useMemo, useState } from 'react';
import { PLAN_LABELS, Profile, daysUntil } from '../types';
import { AddUser } from '../components/AddUser';
import { useDirectory } from '../lib/directory';
import { ago, count, day, downloadCsv } from '../lib/format';
import { setCoach, updateMember } from '../lib/members';
import { go, href } from '../lib/router';
import { matchesPerson } from '../lib/search';
import { Icon } from '../ui/Icon';
import { Avatar, Chips, Empty, EndsBadge, Loading, PageHead, Tabs, useConfirm, useToast } from '../ui/kit';

// Nobody is ever unreachable: the owner's own login is an admin account.
type RoleKey = 'client' | 'coach' | 'admin' | 'all';
type FilterKey = 'all' | 'paying' | 'ending' | 'ended' | 'no_coach' | 'quiet';
type SortKey = 'name' | 'plan' | 'ends' | 'seen' | 'joined';
const PLAN_ORDER: Profile['plan'][] = ['free', 'lite', 'pro', 'pro_max'];
const PAGE = 100;

// Kept while the panel is open, so going back from a member keeps the list as it was.
const kept = { q: '', role: 'client' as RoleKey, filter: 'all' as FilterKey, sort: { key: 'joined' as SortKey, up: false } };

export function Members() {
  const dir = useDirectory();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState(kept.q);
  const [role, setRole] = useState(kept.role);
  const [filter, setFilter] = useState(kept.filter);
  const [sort, setSort] = useState(kept.sort);
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  Object.assign(kept, { q, role, filter, sort });

  const seenAt = (m: Profile) => dir.activity?.get(m.id)?.lastSeen ?? null;
  const fits = (m: Profile, f: FilterKey) => {
    const d = daysUntil(m.plan_expires_at);
    if (f === 'paying') return m.plan !== 'free';
    if (f === 'ending') return d !== null && d >= 0 && d <= 7;
    if (f === 'ended') return d !== null && d < 0;
    if (f === 'no_coach') return m.role === 'client' && !dir.linkByClient.has(m.id);
    if (f === 'quiet') return (daysSinceSeen(seenAt(m)) ?? 999) >= 7;
    return true;
  };

  const ofRole = useMemo(() => (role === 'all' ? dir.accounts : dir.accounts.filter((a) => a.role === role)), [dir.accounts, role]);
  const list = useMemo(() => {
    const value = (m: Profile): string | number =>
      sort.key === 'name' ? dir.nameOf(m.id).toLowerCase() : sort.key === 'plan' ? PLAN_ORDER.indexOf(m.plan) : sort.key === 'ends' ? m.plan_expires_at ?? '' : sort.key === 'seen' ? seenAt(m) ?? '' : m.created_at;
    return ofRole
      .filter((m) => fits(m, filter) && matchesPerson(m, dir.emails.get(m.id) ?? null, q))
      .sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        // Someone without a date goes last whichever way the list is sorted.
        if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
        return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ofRole, filter, q, sort, dir]);
  const elsewhere = role === 'all' || !q.trim() || list.length ? 0 : dir.accounts.filter((a) => matchesPerson(a, dir.emails.get(a.id) ?? null, q)).length;
  const chosen = list.filter((m) => picked.has(m.id) && m.role === 'client');

  const head = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.up ? 'ascending' : 'descending') : 'none'}>
      <button className={sort.key === key ? 'on' : ''} onClick={() => setSort({ key, up: sort.key === key ? !sort.up : key === 'name' })}>
        {label}{sort.key === key ? (sort.up ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );

  async function forEachChosen(what: string, change: (m: Profile) => Promise<string | null>) {
    setBusy(true);
    const failed: string[] = [];
    for (const m of chosen) {
      const e = await change(m);
      if (e) failed.push(`${dir.nameOf(m.id)}: ${e}`);
    }
    await dir.reload();
    setBusy(false);
    setPicked(new Set());
    if (failed.length) toast(`${failed.length} of ${chosen.length} didn't change. ${failed[0]}`, 'error');
    else toast(`${what} for ${count(chosen.length, 'member')}`);
  }

  async function bulkPlan(plan: Profile['plan']) {
    const ends = new Date();
    ends.setMonth(ends.getMonth() + (plan === 'pro' ? 3 : 1));
    const until = plan === 'free' ? null : `${ends.getFullYear()}-${String(ends.getMonth() + 1).padStart(2, '0')}-${String(ends.getDate()).padStart(2, '0')}`;
    const yes = await confirm({
      title: `Move ${count(chosen.length, 'member')} to ${PLAN_LABELS[plan]}?`,
      body: until ? `The plan will run until ${day(until)}. Nobody is charged for it.` : 'They lose what their plan includes. A Google Play subscription keeps charging until it is cancelled there.',
      action: `Move to ${PLAN_LABELS[plan]}`, danger: plan === 'free',
    });
    if (yes) await forEachChosen(`Plan changed to ${PLAN_LABELS[plan]}`, (m) => updateMember(m.id, { plan, plan_expires_at: until }));
  }

  async function bulkCoach(id: string) {
    const name = id === 'none' ? null : dir.nameOf(id);
    const yes = await confirm({ title: name ? `Give ${count(chosen.length, 'member')} to ${name}?` : `Take the coach away from ${count(chosen.length, 'member')}?`, body: name ? `${name} will see their profile, health data, logs and chat.` : undefined, action: name ? `Give to ${name}` : 'Take away', danger: !name });
    if (yes) await forEachChosen(name ? `${name} is now the coach` : 'Coach taken away', (m) => setCoach(m.id, name ? id : null, dir.linkByClient.get(m.id)));
  }

  function save() {
    downloadCsv('transformica-members', list.map((m) => ({
      Name: dir.nameOf(m.id), Role: m.role, Phone: m.phone, Email: dir.emails.get(m.id), Plan: PLAN_LABELS[m.plan], 'Plan ends': m.plan_expires_at,
      Coach: dir.linkByClient.has(m.id) ? dir.nameOf(dir.linkByClient.get(m.id)!.coach_id) : '', Joined: m.created_at.slice(0, 10), 'Last in app': seenAt(m)?.slice(0, 10),
    })));
  }

  const roles = (['client', 'coach', 'admin', 'all'] as const).map((k) => ({ key: k, label: { client: 'Members', coach: 'Coaches', admin: 'Admins', all: 'Everyone' }[k], count: k === 'all' ? dir.accounts.length : dir.accounts.filter((a) => a.role === k).length }));
  const filters = ([['all', 'All'], ['paying', 'Paying'], ['ending', 'Plan ends this week'], ['ended', 'Plan ended'], ['no_coach', 'No coach'], ...(dir.activity ? [['quiet', 'Not seen for 7 days']] : [])] as [FilterKey, string][])
    .map(([key, label]) => ({ key, label, count: key === 'all' ? undefined : ofRole.filter((m) => fits(m, key)).length }));

  return (
    <>
      <PageHead title="Members">
        <button className="btn ghost" onClick={save} disabled={list.length === 0}><Icon name="download" size={16} />Download</button>
        <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add member</button>
      </PageHead>
      {adding && <AddUser role="client" onClose={() => setAdding(false)} onDone={() => (setAdding(false), void dir.reload())} />}
      {dir.error && <div className="error-box" style={{ marginBottom: 16 }}>The accounts didn't load: {dir.error} <button className="btn ghost small" onClick={dir.reload}>Try again</button></div>}

      <Tabs value={role} onChange={(k) => (setRole(k), setPicked(new Set()))} items={roles} />
      <section className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <input className="grow" type="search" aria-label="Search accounts" placeholder={dir.hasEmails ? 'Search by name, email or phone' : 'Search by name or phone'} value={q} onChange={(e) => (setQ(e.target.value), setShown(PAGE))} style={{ maxWidth: 420 }} />
          <Chips value={filter} onChange={(k) => (setFilter(k), setShown(PAGE))} items={filters} />
        </div>
        {chosen.length > 0 && (
          <div className="row" style={{ background: 'var(--blue-tint)', borderRadius: 10, padding: '9px 12px', marginBottom: 12 }}>
            <strong>{count(chosen.length, 'member')} picked</strong>
            <select className="inline" aria-label="Give a coach" value="" disabled={busy} onChange={(e) => e.target.value && void bulkCoach(e.target.value)}>
              <option value="">Give a coach</option>
              {dir.coaches.map((c) => <option key={c.id} value={c.id}>{dir.nameOf(c.id)}</option>)}
              <option value="none">No coach</option>
            </select>
            <select className="inline" aria-label="Change plan" value="" disabled={busy} onChange={(e) => e.target.value && void bulkPlan(e.target.value as Profile['plan'])}>
              <option value="">Change plan</option>
              {PLAN_ORDER.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
            </select>
            {busy && <span className="muted">Saving</span>}
            <div className="spacer" />
            <button className="btn ghost small" onClick={() => setPicked(new Set())}>Clear</button>
          </div>
        )}
        {dir.loading ? <Loading rows={8} /> : list.length === 0 ? (
          <Empty icon="members" title="Nobody matches">
            {elsewhere > 0 ? <button className="btn ghost small" onClick={() => (setRole('all'), setFilter('all'))}>Show {count(elsewhere, 'other account')} that match</button> : 'Try another name or filter.'}
          </Empty>
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 28 }}><input type="checkbox" aria-label="Pick everyone shown" checked={chosen.length > 0 && list.slice(0, shown).every((m) => m.role !== 'client' || picked.has(m.id))} onChange={(e) => setPicked(e.target.checked ? new Set(list.slice(0, shown).filter((m) => m.role === 'client').map((m) => m.id)) : new Set())} /></th>
                    {head('name', 'Name')}
                    <th>Phone</th>
                    {head('plan', 'Plan')}
                    {head('ends', 'Plan ends')}
                    <th>Coach</th>
                    {dir.activity && head('seen', 'Last in app')}
                    {head('joined', 'Joined')}
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, shown).map((m) => {
                    const link = dir.linkByClient.get(m.id);
                    return (
                      <tr key={m.id} className="tap" onClick={(e) => !(e.target as HTMLElement).closest('a,input') && go('members', m.id)}>
                        <td>{m.role === 'client' && <input type="checkbox" aria-label={`Pick ${dir.nameOf(m.id)}`} checked={picked.has(m.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (!n.delete(m.id)) n.add(m.id); return n; })} />}</td>
                        <td>
                          <div className="person">
                            <Avatar p={m} />
                            <div>
                              <a href={href('members', m.id)} className="linklike" style={{ textDecoration: 'none' }}>{dir.nameOf(m.id)}</a>
                              {m.role !== 'client' && role === 'all' && <span className="badge blue" style={{ marginLeft: 7 }}>{m.role === 'admin' ? 'Admin' : 'Coach'}</span>}
                              {dir.emails.has(m.id) && <div className="muted">{dir.emails.get(m.id)}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>{m.phone ?? <span className="muted">None</span>}</td>
                        <td><span className={`badge ${m.plan === 'free' ? 'dim' : 'blue'}`}>{PLAN_LABELS[m.plan]}</span></td>
                        <td style={{ whiteSpace: 'nowrap' }}>{m.plan_expires_at ? <EndsBadge date={m.plan_expires_at} /> : <span className="muted">{m.plan === 'free' ? '' : 'No end date'}</span>}</td>
                        <td>{link ? dir.nameOf(link.coach_id) : <span className="muted">None</span>}</td>
                        {dir.activity && <td className="muted" style={{ whiteSpace: 'nowrap' }}>{ago(seenAt(m))}</td>}
                        <td className="muted" style={{ whiteSpace: 'nowrap' }}>{day(m.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {list.length > shown && <button className="btn ghost" style={{ width: '100%', marginTop: 12 }} onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more of {list.length}</button>}
          </>
        )}
      </section>
    </>
  );
}

/** Whole days since an account was last in the app. Null when never. */
function daysSinceSeen(iso: string | null): number | null {
  return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null;
}
