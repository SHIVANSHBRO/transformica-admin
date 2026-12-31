// The change log (admin_audit), in words.

import { PLAN_LABELS, Profile } from '../types';
import { day } from './format';

export type AuditRow = { id: string; admin_id: string | null; action: string; target: string | null; detail: Record<string, unknown> | null; created_at: string };

export const SETTING_LABEL: Record<string, string> = {
  feature_exercise_3d: '3D exercise figures',
  feature_supplements: 'Supplement store',
  feature_live_classes: 'Live classes',
};
const ROLE: Record<string, string> = { client: 'member', coach: 'coach', admin: 'admin' };
const pair = (v: unknown): [unknown, unknown] | null => (Array.isArray(v) && v.length === 2 ? [v[0], v[1]] : null);

/** What happened. Without the member's name unless `withName` is set. */
export function describeChange(a: AuditRow, nameOf: (id: string | null) => string, withName = false): string {
  const d = a.detail ?? {};
  const who = withName && a.target ? `${nameOf(a.target)}: ` : '';
  if (a.action === 'setting') return `${SETTING_LABEL[a.target ?? ''] ?? a.target} switched ${d.to === true ? 'on' : 'off'}`;
  if (a.action === 'member_change') {
    const parts: string[] = [];
    const plan = pair(d.plan);
    const ends = pair(d.plan_expires_at);
    const role = pair(d.role);
    const trial = pair(d.trial_override);
    if (plan) parts.push(`plan ${PLAN_LABELS[plan[0] as Profile['plan']] ?? plan[0]} to ${PLAN_LABELS[plan[1] as Profile['plan']] ?? plan[1]}`);
    if (ends) parts.push(ends[1] ? `ends ${day(String(ends[1]))}${ends[0] ? ` (was ${day(String(ends[0]))})` : ''}` : 'end date cleared');
    if (role) parts.push(`${ROLE[String(role[0])] ?? role[0]} to ${ROLE[String(role[1])] ?? role[1]}`);
    if (trial) parts.push(trial[1] ? 'one more trial allowed' : 'extra trial taken back');
    const text = parts.join(', ');
    return who ? who + text : text.charAt(0).toUpperCase() + text.slice(1);
  }
  const label: Record<string, string> = { delete_user: 'Account deleted', create_user: 'Account created', invite_user: 'Account created with a code', resend_invite: 'Sign-in code sent' };
  const extra = typeof d.first_name === 'string' ? d.first_name : typeof d.name === 'string' ? d.name : '';
  return `${label[a.action] ?? a.action.replace(/_/g, ' ')}${extra ? `: ${extra}` : ''}`;
}
