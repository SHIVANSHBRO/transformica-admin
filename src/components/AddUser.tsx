import { useState } from 'react';
import { adminOp } from '../supabase';
import { Modal, Tabs, useToast } from '../ui/kit';

/** Creates a member or a coach: by an emailed code, or with a starter password. */
export function AddUser({ role, onClose, onDone }: { role: 'client' | 'coach'; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  // An emailed code means nobody ever handles a password. The password way is
  // for members who have no email address to send a code to.
  const [method, setMethod] = useState<'invite' | 'password'>('invite');
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The coach app signs in with email only, so a coach always needs one.
  const isCoach = role === 'coach';
  const isInvite = method === 'invite';
  const app = isCoach ? 'Transformica Coach' : 'Transformica';
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => (setForm((f) => ({ ...f, [key]: e.target.value })), setError(null));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const first_name = form.name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    if (!first_name) return setError('Enter a first name');
    if (!email && (isInvite || isCoach)) return setError(isInvite ? 'The code goes out by email, so enter an email address' : 'Coaches sign in with their email, so enter one');
    if (!isInvite && !phone && !email) return setError('Enter a phone number or an email');
    if (!isInvite && form.password.length < 6) return setError('Use at least 6 characters for the password');
    setBusy(true);
    const res = await adminOp(
      isInvite ? { action: 'invite_user', first_name, role, email } : { action: 'create_user', first_name, role, password: form.password, ...(phone ? { phone } : {}), ...(email ? { email } : {}) }
    );
    setBusy(false);
    if (res.error) return setError(res.error);
    // A warning means the account exists but the email bounced.
    if (res.warning) toast(String(res.warning), 'error');
    else toast(isInvite ? `Code sent to ${email}` : `${first_name}'s account is ready`);
    onDone();
  }

  return (
    <Modal title={isCoach ? 'Add a coach' : 'Add a member'} onClose={onClose} slim>
      <Tabs value={method} onChange={(m) => (setMethod(m), setError(null))} items={[{ key: 'invite', label: 'Send a code' }, { key: 'password', label: 'Set a password' }]} />
      <form onSubmit={submit} className="stack" style={{ gap: 13 }}>
        <label className="field">First name<input value={form.name} onChange={set('name')} autoFocus /></label>
        <label className="field">{isInvite || isCoach ? 'Email' : 'Email (optional)'}<input type="email" value={form.email} onChange={set('email')} autoComplete="off" /></label>
        {!isInvite && <label className="field">{isCoach ? 'Phone (optional)' : 'Phone'}<input type="tel" value={form.phone} onChange={set('phone')} placeholder="10 digits" /></label>}
        {!isInvite && <label className="field">Starter password<input value={form.password} onChange={set('password')} autoComplete="new-password" /></label>}
        <p className="muted">
          {isInvite
            ? `They open the ${app} app, enter this email and tap "Email me a code instead". If the code has expired, that button sends a new one.`
            : `Pass the ${isCoach || form.email ? 'email' : 'phone number'} and password on yourself. They sign in with them in the ${app} app.`}
        </p>
        {error && <div className="error-box" role="alert">{error}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Working' : isInvite ? 'Send code' : `Create ${isCoach ? 'coach' : 'member'}`}</button>
      </form>
    </Modal>
  );
}
