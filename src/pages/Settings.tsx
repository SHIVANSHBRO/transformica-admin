import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { SETTING_LABEL, describeChange, type AuditRow } from '../lib/audit';
import { useDirectory } from '../lib/directory';
import { day, dayTime, inr } from '../lib/format';
import { readTheme, setTheme, type Theme } from '../lib/theme';
import { Chips, Loading, PageHead, Switch, useConfirm, useToast } from '../ui/kit';

const SWITCHES: { key: string; what: string; on: string; off: string }[] = [
  { key: 'feature_exercise_3d', what: 'Members with version 55 or later see the moving 3D figure instead of the clip. Admins always see it.', on: 'Every member with version 55 or later sees the 3D figures the next time they open the app.', off: 'Members go back to the clips. Admins still see the figures.' },
  { key: 'feature_supplements', what: 'The Supplements page in the app, where members place orders.', on: 'Members can see the store and place orders. Orders come up on Today.', off: 'The store disappears from the app. Orders already placed stay.' },
  { key: 'feature_live_classes', what: 'Live video classes, in the member app and the coach app.', on: 'Classes show in both apps. Joining works only once the video service is set up.', off: 'Classes disappear from both apps.' },
];

// What one call costs, worked out from its usual size and the model's price. A guide, not a bill.
const AI: Record<string, { label: string; rupees: number }> = {
  'aasha-chat': { label: 'Aasha chat', rupees: 0.06 },
  'food-vision': { label: 'Food and label photos', rupees: 0.05 },
  'food-text': { label: 'Typed and spoken meals', rupees: 0.03 },
  'form-coach': { label: 'Form check reviews', rupees: 0.06 },
  'micro-analysis': { label: 'Vitamins and minerals', rupees: 0.06 },
  'body-fat-vision': { label: 'Body fat from a photo', rupees: 2.2 },
  'lab-report-parse': { label: 'Lab reports', rupees: 6 },
};
/** Counted in the same table, but no AI runs for them. */
const NOT_AI = ['play-verify', 'form-scan', 'form-coach-trial'];
type AiRow = { fn_name: string; calls: number; members: number; last_used: string };

export function Settings() {
  const dir = useDirectory();
  const toast = useToast();
  const confirm = useConfirm();
  const [values, setValues] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ai, setAi] = useState<AiRow[] | null | 'missing'>(null);
  const [log, setLog] = useState<AuditRow[] | null>(null);
  const [theme, pickTheme] = useState<Theme>(readTheme);

  const loadLog = useCallback(async () => {
    const { data } = await supabase.from('admin_audit').select('id, admin_id, action, target, detail, created_at').order('created_at', { ascending: false }).limit(60);
    setLog((data as AuditRow[]) ?? []);
  }, []);
  useEffect(() => {
    supabase.from('app_settings').select('key, value').then(({ data, error: e }) => {
      setError(e?.message ?? null);
      setValues(Object.fromEntries(((data as { key: string; value: unknown }[]) ?? []).map((r) => [r.key, r.value])));
    });
    supabase.rpc('admin_ai_usage', { p_days: 30 }).then(({ data, error: e }) => setAi(e ? 'missing' : ((data as AiRow[]) ?? []).filter((r) => !NOT_AI.includes(r.fn_name))));
    void loadLog();
  }, [loadLog]);

  async function flip(s: (typeof SWITCHES)[number], on: boolean) {
    if (!(await confirm({ title: `Switch ${on ? 'on' : 'off'} ${SETTING_LABEL[s.key]}?`, body: on ? s.on : s.off, action: `Switch ${on ? 'on' : 'off'}` }))) return;
    setBusy(s.key);
    const { error: e } = await supabase.rpc('admin_set_setting', { p_key: s.key, p_value: on });
    setBusy(null);
    if (e) return toast(/admin_set_setting/.test(e.message) ? 'Paste migration 0114 first, then this switch works' : e.message, 'error');
    setValues((v) => ({ ...v, [s.key]: on }));
    toast(`${SETTING_LABEL[s.key]} switched ${on ? 'on' : 'off'}`);
    void loadLog();
  }

  const spent = Array.isArray(ai) ? ai.reduce((sum, r) => sum + (AI[r.fn_name]?.rupees ?? 0) * r.calls, 0) : 0;
  return (
    <>
      <PageHead title="Settings" />
      <div className="cols">
        <div>
          <section className="card">
            <h2>What members see</h2>
            {error ? <div className="error-box">{error}</div> : !values ? <Loading rows={3} /> : SWITCHES.map((s, i) => (
              <div key={s.key} className="row" style={{ padding: '13px 0', borderTop: i ? '1px solid var(--hairline)' : undefined, flexWrap: 'nowrap', gap: 16 }}>
                <div style={{ flex: 1 }}><strong>{SETTING_LABEL[s.key]}</strong><div className="muted">{s.what}</div></div>
                <Switch label={SETTING_LABEL[s.key]} on={values[s.key] === true} disabled={busy === s.key} onChange={(on) => void flip(s, on)} />
              </div>
            ))}
          </section>

          <section className="card">
            <div className="card-head"><h2>AI use</h2><span className="muted">Last 30 days</span></div>
            {ai === null ? <Loading rows={4} /> : ai === 'missing' ? <p className="muted">Paste migration 0114 to see this.</p> : ai.length === 0 ? <p className="muted">Nobody has used an AI feature in the last 30 days.</p> : (
              <>
                <div className="table-scroll"><table>
                  <thead><tr><th>Feature</th><th className="r">Uses</th><th className="r">Members</th><th>Last used</th><th className="r">About</th></tr></thead>
                  <tbody>{ai.map((r) => <tr key={r.fn_name}><td><strong>{AI[r.fn_name]?.label ?? r.fn_name}</strong></td><td className="r num">{r.calls.toLocaleString('en-IN')}</td><td className="r num">{r.members}</td><td className="muted">{day(r.last_used)}</td><td className="r num">{AI[r.fn_name] ? (AI[r.fn_name].rupees * r.calls < 1 ? 'Under ₹1' : inr(AI[r.fn_name].rupees * r.calls)) : <span className="muted">Free</span>}</td></tr>)}</tbody>
                </table></div>
                <p className="muted" style={{ marginTop: 10 }}>About {spent < 1 ? 'under ₹1' : inr(spent)} in all, from the usual size of each call. The exact bill is in the Anthropic console.</p>
              </>
            )}
          </section>

          <section className="card">
            <h2>Changes by admins</h2>
            {!log ? <Loading rows={4} /> : log.length === 0 ? <p className="muted">None written down yet.</p> : (
              <ul className="notes">{log.map((a) => <li key={a.id}><div>{describeChange(a, dir.nameOf, true)}</div><div className="muted">{dir.nameOf(a.admin_id)}, {dayTime(a.created_at)}</div></li>)}</ul>
            )}
          </section>
        </div>

        <div>
          <section className="card">
            <h2>This panel</h2>
            <Chips value={theme} onChange={(t) => (setTheme(t), pickTheme(t))} items={[{ key: 'system', label: 'Like this computer' }, { key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }]} />
          </section>
          <section className="card">
            <h2>Only in the SQL editor</h2>
            <div className="stack" style={{ gap: 14 }}>
              <div><strong>Payments go through {values ? (values.billing_provider === 'razorpay' ? 'Razorpay' : 'Google Play') : '…'}</strong><p className="muted">An app on the Play Store has to sell plans through Google Play.</p></div>
              <div><strong>Phone number check is {values ? (values.phone_verification_required === true ? 'on' : 'off') : '…'}</strong><p className="muted">When it's on, nobody gets in without a code sent to their phone.</p></div>
              <p className="muted">Set wrongly, either one stops sales or locks people out, so there is no switch for them.</p>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
