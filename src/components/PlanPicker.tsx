// Choose a workout or diet plan from the library, for one member.

import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { DIET_GOAL_LABELS, DIET_TYPE_LABELS, DietTemplate, PROGRAMME_GOAL_LABELS, WorkoutTemplate } from '../types';
import { assignDiet, assignWorkout } from '../lib/members';
import { Loading, Modal, useToast } from '../ui/kit';

const workoutLine = (t: WorkoutTemplate) => [t.goal && PROGRAMME_GOAL_LABELS[t.goal], t.level && t.level[0].toUpperCase() + t.level.slice(1), t.days_per_week ? `${t.days_per_week} days a week` : null].filter(Boolean).join(', ') || 'Single session';
const dietLine = (t: DietTemplate) => [t.daily_kcal ? `${t.daily_kcal.toLocaleString('en-IN')} kcal` : null, t.daily_protein_g ? `${t.daily_protein_g} g protein` : null, DIET_TYPE_LABELS[t.diet_type], t.goal && DIET_GOAL_LABELS[t.goal]].filter(Boolean).join(', ');

export function PlanPicker({ kind, memberId, memberName, onClose, onDone }: { kind: 'workout' | 'diet'; memberId: string; memberName: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<(WorkoutTemplate | DietTemplate)[] | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [targets, setTargets] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const line = (t: WorkoutTemplate | DietTemplate) => (kind === 'workout' ? workoutLine(t as WorkoutTemplate) : dietLine(t as DietTemplate));

  useEffect(() => {
    supabase.from(kind === 'workout' ? 'workout_plan_templates' : 'diet_plan_templates').select('*').order('title').then(({ data, error: e }) => {
      setError(e?.message ?? null);
      setList((data as (WorkoutTemplate | DietTemplate)[]) ?? []);
    });
  }, [kind]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (list ?? []).filter((t) => words.every((w) => `${t.title} ${line(t)}`.toLowerCase().replace(/,(?=\d)/g, '').includes(w.replace(/,/g, ''))));
  const chosen = list?.find((t) => t.id === pick);

  async function assign() {
    if (!chosen) return;
    setBusy(true);
    const e = kind === 'workout' ? await assignWorkout(chosen as WorkoutTemplate, [memberId]) : await assignDiet(chosen as DietTemplate, [memberId], targets);
    setBusy(false);
    if (e) return setError(e);
    toast(`${memberName} now has "${chosen.title}"`);
    onDone();
  }

  return (
    <Modal title={kind === 'workout' ? 'Give a workout plan' : 'Give a diet plan'} onClose={onClose}>
      <input type="search" autoFocus aria-label="Search plans" placeholder={kind === 'workout' ? 'Search: fat loss, 4 days, home' : 'Search: veg, cutting, 1800'} value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ maxHeight: '44vh', overflowY: 'auto', margin: '12px 0', border: '1px solid var(--hairline)', borderRadius: 10 }} role="radiogroup" aria-label="Plans">
        {!list ? <div style={{ padding: 14 }}><Loading /></div> : shown.length === 0 ? <p className="muted" style={{ padding: 14 }}>No plan matches.</p> : shown.map((t) => (
          <label key={t.id} style={{ display: 'flex', gap: 6, padding: '9px 13px', borderBottom: '1px solid var(--hairline)', cursor: 'pointer', background: pick === t.id ? 'var(--blue-tint)' : undefined }}>
            <input type="radio" name="plan" checked={pick === t.id} onChange={() => setPick(t.id)} style={{ marginTop: 3 }} />
            <span><strong>{t.title}</strong><span className="muted" style={{ display: 'block' }}>{line(t)}</span></span>
          </label>
        ))}
      </div>
      {kind === 'diet' && <label style={{ display: 'block', marginBottom: 12 }}><input type="checkbox" checked={targets} onChange={(e) => setTargets(e.target.checked)} />Set its calories and macros as the daily targets too</label>}
      {error && <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={!chosen || busy} onClick={assign}>{busy ? 'Giving' : 'Give this plan'}</button>
      </div>
    </Modal>
  );
}
