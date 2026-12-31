// What a member has logged: training, form checks and food.

import { Fragment, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Profile } from '../types';
import { fetchAll } from '../lib/fetchAll';
import { count, day, isoDay } from '../lib/format';
import { Columns } from '../ui/charts';
import { Empty, Loading } from '../ui/kit';

const weekday = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

type LoggedSet = { weightKg: number; reps: number; rir: number | null };
type LoggedDay = { date: string; exercises: { name: string; sets: LoggedSet[] }[]; totalSets: number; volumeKg: number; avgRir: number | null };
type RawLog = {
  completed_at: string; actual_sets: number | null; actual_reps: string | null; actual_weight_kg: number | null; rir: number | null;
  plan_exercise: { exercise: { name: string } | null } | null;
};

function repsOf(reps: string | null): number {
  const m = reps?.match(/\d+/g);
  return m ? Math.max(...m.map(Number)) : 0;
}

function byDay(rows: RawLog[]): LoggedDay[] {
  const days = new Map<string, Map<string, LoggedSet[]>>();
  for (const row of rows) {
    const name = row.plan_exercise?.exercise?.name ?? 'Deleted exercise';
    const date = isoDay(new Date(row.completed_at));
    const d = days.get(date) ?? new Map<string, LoggedSet[]>();
    const sets = d.get(name) ?? [];
    for (let i = 0; i < (row.actual_sets ?? 1); i++) sets.push({ weightKg: Number(row.actual_weight_kg) || 0, reps: repsOf(row.actual_reps), rir: row.rir });
    d.set(name, sets);
    days.set(date, d);
  }
  return [...days].map(([date, map]) => {
    const exercises = [...map].map(([name, sets]) => ({ name, sets }));
    const all = exercises.flatMap((e) => e.sets);
    const rated = all.filter((s) => s.rir != null);
    return {
      date, exercises, totalSets: all.length,
      volumeKg: Math.round(all.reduce((sum, s) => sum + s.weightKg * s.reps, 0)),
      avgRir: rated.length ? Math.round((rated.reduce((sum, s) => sum + s.rir!, 0) / rated.length) * 10) / 10 : null,
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function TrainingLog({ memberId }: { memberId: string }) {
  const [days, setDays] = useState<LoggedDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    fetchAll<RawLog>((a, b) =>
      supabase.from('workout_logs')
        .select('completed_at, actual_sets, actual_reps, actual_weight_kg, rir, plan_exercise:workout_plan_exercises(exercise:exercises(name))')
        .eq('client_id', memberId).gte('completed_at', since).order('completed_at', { ascending: false }).order('id').range(a, b) as never
    ).then((rows) => !gone && setDays(byDay(rows)), (e: Error) => !gone && setError(e.message));
    return () => void (gone = true);
  }, [memberId]);

  return (
    <section className="card">
      <div className="card-head"><h2>Workouts</h2><span className="muted">Last 30 days</span></div>
      {error ? <div className="error-box">{error}</div> : !days ? <Loading /> : days.length === 0 ? <Empty icon="workouts" title="No workouts logged">Nothing in the last 30 days.</Empty> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Day</th><th className="r">Sets</th><th className="r">Weight lifted</th><th>Reps left in the tank</th><th /></tr></thead>
            <tbody>
              {days.map((d) => (
                <Fragment key={d.date}>
                  <tr>
                    <td><strong>{weekday(d.date)}</strong></td>
                    <td className="r num">{d.totalSets}</td>
                    <td className="r num">{d.volumeKg.toLocaleString('en-IN')} kg</td>
                    {/* Everything at or near failure is the thing worth noticing. */}
                    <td>{d.avgRir != null ? <span className={`badge ${d.avgRir <= 0.5 ? 'warn' : 'dim'}`}>{d.avgRir} on average</span> : <span className="muted">Not rated</span>}</td>
                    <td className="r"><button className="btn ghost small" aria-expanded={open === d.date} onClick={() => setOpen(open === d.date ? null : d.date)}>{open === d.date ? 'Close' : 'See sets'}</button></td>
                  </tr>
                  {open === d.date && (
                    <tr>
                      <td colSpan={5} className="opened">
                        {d.exercises.map((e) => (
                          <div key={e.name} style={{ padding: '3px 0' }}>
                            <strong>{e.name}</strong>
                            <span className="muted num" style={{ marginLeft: 8 }}>{e.sets.map((s) => `${s.weightKg ? `${s.weightKg} kg × ` : ''}${s.reps}${s.rir != null ? ` (${s.rir} left)` : ''}`).join(', ')}</span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type FormCheck = { id: string; score: number | null; total_reps: number | null; ai_summary: string | null; created_at: string };

export function FormChecks({ memberId }: { memberId: string }) {
  const [rows, setRows] = useState<FormCheck[] | null>(null);
  useEffect(() => {
    let gone = false;
    supabase.from('form_checks').select('id, score, total_reps, ai_summary, created_at').eq('user_id', memberId).order('created_at', { ascending: false }).limit(5)
      .then(({ data }) => !gone && setRows((data as FormCheck[]) ?? []));
    return () => void (gone = true);
  }, [memberId]);
  return (
    <section className="card">
      <h2>Form checks</h2>
      {!rows ? <Loading rows={2} /> : rows.length === 0 ? <p className="muted">None yet.</p> : (
        <ul className="notes">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="row"><strong>{r.score != null ? `${r.score} out of 100` : 'No score'}</strong><span className="muted">{day(r.created_at)}{r.total_reps ? `, ${count(r.total_reps, 'rep')}` : ''}</span></div>
              {r.ai_summary && <p style={{ marginTop: 3, maxWidth: '68ch' }}>{r.ai_summary}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type FoodRow = { logged_at: string; name: string | null; meal_type: string | null; kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null };
type FoodDay = { date: string; kcal: number; protein: number; carbs: number; fat: number; rows: FoodRow[] };
const FOOD_DAYS = 14;
const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];

export function FoodLog({ member }: { member: Profile }) {
  const [days, setDays] = useState<FoodDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (FOOD_DAYS - 1));
    fetchAll<FoodRow>((a, b) =>
      supabase.from('nutrition_log').select('logged_at, name, meal_type, kcal, protein_g, carbs_g, fat_g').eq('user_id', member.id).gte('logged_at', since.toISOString()).order('logged_at', { ascending: false }).order('id').range(a, b)
    ).then((rows) => {
      if (gone) return;
      const map = new Map<string, FoodDay>();
      for (const r of rows) {
        const date = isoDay(new Date(r.logged_at));
        const d = map.get(date) ?? { date, kcal: 0, protein: 0, carbs: 0, fat: 0, rows: [] };
        d.kcal += r.kcal ?? 0;
        d.protein += Number(r.protein_g) || 0;
        d.carbs += Number(r.carbs_g) || 0;
        d.fat += Number(r.fat_g) || 0;
        d.rows.push(r);
        map.set(date, d);
      }
      setDays([...map.values()].sort((a, b) => b.date.localeCompare(a.date)));
    }, (e: Error) => !gone && setError(e.message));
    return () => void (gone = true);
  }, [member.id]);

  const series = days && Array.from({ length: FOOD_DAYS }, (_, i) => {
    const at = new Date();
    at.setDate(at.getDate() - (FOOD_DAYS - 1 - i));
    const date = isoDay(at);
    return { label: weekday(date), tick: i % 3 === 0 ? day(date) : undefined, value: Math.round(days.find((d) => d.date === date)?.kcal ?? 0), dim: date === isoDay() };
  });
  const full = days?.filter((d) => d.date !== isoDay()) ?? [];
  const mean = (pick: (d: FoodDay) => number) => Math.round(full.reduce((s, d) => s + pick(d), 0) / Math.max(1, full.length));

  return (
    <section className="card">
      <div className="card-head"><h2>Food</h2><span className="muted">Last {FOOD_DAYS} days</span></div>
      {error ? <div className="error-box">{error}</div> : !days || !series ? <Loading /> : days.length === 0 ? <Empty icon="diets" title="No meals logged">Nothing in the last {FOOD_DAYS} days.</Empty> : (
        <>
          <Columns
            data={series} format={(n) => n.toLocaleString('en-IN')}
            read={(p) => <><b>{p.value.toLocaleString('en-IN')} kcal</b>, {p.label}</>}
            idle={full.length ? <><b>{mean((d) => d.kcal).toLocaleString('en-IN')} kcal</b> and <b>{mean((d) => d.protein)} g protein</b> on a logged day{member.daily_kcal_target ? `. Target ${member.daily_kcal_target.toLocaleString('en-IN')} kcal${member.daily_protein_target ? `, ${member.daily_protein_target} g` : ''}` : ''}</> : 'Only today so far'}
          />
          <div className="table-scroll" style={{ marginTop: 14 }}>
            <table>
              <thead><tr><th>Day</th><th className="r">Kcal</th><th className="r">Protein</th><th className="r">Carbs</th><th className="r">Fat</th><th /></tr></thead>
              <tbody>
                {days.map((d) => (
                  <Fragment key={d.date}>
                    <tr>
                      <td><strong>{weekday(d.date)}</strong></td>
                      <td className="r num">{Math.round(d.kcal).toLocaleString('en-IN')}</td>
                      <td className="r num">{Math.round(d.protein)} g</td>
                      <td className="r num">{Math.round(d.carbs)} g</td>
                      <td className="r num">{Math.round(d.fat)} g</td>
                      <td className="r"><button className="btn ghost small" aria-expanded={open === d.date} onClick={() => setOpen(open === d.date ? null : d.date)}>{open === d.date ? 'Close' : count(d.rows.length, 'item')}</button></td>
                    </tr>
                    {open === d.date && (
                      <tr>
                        <td colSpan={6} className="opened">
                          {[...MEALS, ''].map((meal) => {
                            const rows = d.rows.filter((r) => (meal ? r.meal_type === meal : !MEALS.includes(r.meal_type ?? '')));
                            return rows.length === 0 ? null : (
                              <div key={meal} style={{ padding: '3px 0' }}>
                                <strong>{meal ? meal[0].toUpperCase() + meal.slice(1) : 'Other'}</strong>
                                <span className="muted" style={{ marginLeft: 8 }}>{rows.map((r) => `${r.name ?? 'Food'}${r.kcal ? ` (${r.kcal})` : ''}`).join(', ')}</span>
                              </div>
                            );
                          })}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
