import { useState } from 'react';
import { useDirectory } from '../lib/directory';
import { count } from '../lib/format';
import { useQueue } from '../lib/queue';
import { Modal, useToast } from '../ui/kit';
import { MemberPicker } from './MemberPicker';

/** Gives one plan to any number of members. */
export function AssignMembers({ title, option, assign, onClose }: { title: string; option?: string; assign: (ids: string[], option: boolean) => Promise<string | null>; onClose: () => void }) {
  const dir = useDirectory();
  const queue = useQueue();
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ticked, setTicked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    const e = await assign([...picked], ticked);
    setBusy(false);
    if (e) return setError(e);
    toast(`"${title}" given to ${count(picked.size, 'member')}`);
    void queue.reload();
    onClose();
  }

  return (
    <Modal title={`Give "${title}"`} onClose={onClose}>
      <MemberPicker clients={dir.members} checked={picked} onChange={setPicked} />
      {option && <label style={{ display: 'block', marginTop: 14 }}><input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />{option}</label>}
      {error && <div className="error-box" role="alert" style={{ marginTop: 12 }}>{error}</div>}
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy || picked.size === 0} onClick={go}>{busy ? 'Giving' : picked.size ? `Give to ${count(picked.size, 'member')}` : 'Pick members'}</button>
      </div>
    </Modal>
  );
}
