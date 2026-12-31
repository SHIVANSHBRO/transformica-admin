// Changes to a member that more than one page can make. Each returns an error
// message, or null when it worked.

import { supabase } from '../supabase';
import { CoachLink, DietTemplate, Profile, WorkoutTemplate, WorkoutTemplateExercise } from '../types';
import { isoDay } from './format';

export async function updateMember(id: string, patch: Partial<Profile>): Promise<string | null> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  return error?.message ?? null;
}

/** Null takes the coach away. */
export async function setCoach(clientId: string, coachId: string | null, existing: CoachLink | undefined): Promise<string | null> {
  const { error } = !coachId
    ? await supabase.from('coach_clients').delete().eq('client_id', clientId)
    : existing
      ? await supabase.from('coach_clients').update({ coach_id: coachId }).eq('client_id', clientId)
      : await supabase.from('coach_clients').insert({ coach_id: coachId, client_id: clientId, status: 'active' });
  return error?.message ?? null;
}

// "8-12" -> 12; matches the app's progressive-overload seeding.
function parseRepTarget(reps: string): number | null {
  const m = reps.match(/\d+/g);
  return m ? Math.max(...m.map(Number)) : null;
}

export async function assignWorkout(tpl: WorkoutTemplate, clientIds: string[]): Promise<string | null> {
  // Day first, then position: ordering by order_index alone interleaves
  // Monday's and Thursday's rows of a multi-day programme.
  const { data: rows, error: readError } = await supabase
    .from('workout_plan_template_exercises')
    .select('*')
    .eq('template_id', tpl.id)
    .order('day_of_week', { nullsFirst: true })
    .order('order_index');
  if (readError || !rows?.length) return readError?.message ?? 'This plan has no exercises';

  const { data: plans, error: planError } = await supabase
    .from('workout_plans')
    .insert(
      clientIds.map((clientId) => ({
        client_id: clientId,
        coach_id: null,
        title: tpl.title,
        phase_label: [tpl.level, tpl.goal].filter(Boolean).join(' · ').toUpperCase() || null,
        starts_on: isoDay(),
      }))
    )
    .select('id');
  if (planError || !plans) return planError?.message ?? 'Could not create the plans';

  // A row's own weekday wins. Only plans without weekdays (single sessions)
  // land on today; giving every row today would squeeze a whole week into one.
  const today = new Date().getDay();
  const { error } = await supabase.from('workout_plan_exercises').insert(
    plans.flatMap((p) =>
      (rows as WorkoutTemplateExercise[]).map((e) => ({
        plan_id: p.id,
        exercise_id: e.exercise_id,
        day_of_week: e.day_of_week ?? today,
        sets: e.sets,
        reps: e.reps,
        rep_target: parseRepTarget(e.reps),
        target_weight_kg: e.target_weight_kg,
        set_weights_kg: e.set_weights_kg ?? null,
        time_under_tension_sec: e.time_under_tension_sec ?? 40,
        rest_seconds: e.rest_seconds,
        rir_low: e.rir_low ?? null,
        rir_high: e.rir_high ?? null,
        notes: e.notes ?? null,
        order_index: e.order_index,
      }))
    )
  );
  if (!error) return null;
  // Don't leave members holding empty plans titled like the template.
  await supabase.from('workout_plans').delete().in('id', plans.map((p) => p.id));
  return error.message;
}

export async function assignDiet(tpl: DietTemplate, ids: string[], alsoTargets: boolean): Promise<string | null> {
  const { data: session } = await supabase.auth.getSession();
  // One active diet plan per member: retire their current ones first.
  const { data: retired, error: retireError } = await supabase.from('diet_plans').update({ active: false }).in('user_id', ids).eq('active', true).select('id');
  if (retireError) return retireError.message;

  const { error } = await supabase.from('diet_plans').insert(
    ids.map((userId) => ({
      user_id: userId,
      title: tpl.title,
      diet_type: tpl.diet_type,
      goal: tpl.goal,
      daily_kcal: tpl.daily_kcal,
      daily_protein_g: tpl.daily_protein_g,
      daily_carbs_g: tpl.daily_carbs_g,
      daily_fat_g: tpl.daily_fat_g,
      meals: tpl.meals,
      notes: tpl.notes,
      active: true,
      created_by: session.session?.user.id ?? null,
    }))
  );
  if (error) {
    // Give everyone their old plan back rather than leaving them with none.
    if (retired?.length) await supabase.from('diet_plans').update({ active: true }).in('id', retired.map((r) => r.id));
    return error.message;
  }
  if (!alsoTargets) return null;
  const patch = {
    ...(tpl.daily_kcal ? { daily_kcal_target: tpl.daily_kcal } : {}),
    ...(tpl.daily_protein_g ? { daily_protein_target: tpl.daily_protein_g } : {}),
    ...(tpl.daily_carbs_g ? { daily_carbs_target: tpl.daily_carbs_g } : {}),
    ...(tpl.daily_fat_g ? { daily_fat_target: tpl.daily_fat_g } : {}),
  };
  if (Object.keys(patch).length === 0) return null;
  const { error: targetError } = await supabase.from('profiles').update(patch).in('id', ids);
  return targetError ? `The plan is assigned, but the daily targets were not set: ${targetError.message}` : null;
}
