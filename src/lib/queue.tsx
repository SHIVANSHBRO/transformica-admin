// What is waiting for the admin, worked out from the live tables. Today shows
// the list, the side menu shows the counts.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../supabase';
import { PLAN_LABELS, Profile, daysUntil } from '../types';
import type { IconName } from '../ui/Icon';
import { useDirectory } from './directory';
import { fetchAll } from './fetchAll';
import { count, hoursSince, inr, isoDay, waited, whatsapp } from './format';
import { href } from './router';

/** Every paying member gets their first plans within this many hours. */
export const FIRST_PLAN_HOURS = 48;

export type QueueItem = {
  key: string;
  group: 'reply' | 'plan' | 'note' | 'payment' | 'order' | 'food' | 'renewal' | 'coach' | 'feedback';
  icon: IconName;
  tone: 'bad' | 'warn' | 'dim';
  title: string;
  detail: string;
  /** How long it has waited, or when it is due. */
  when: string;
  late: boolean;
  /** Lower comes first. */
  rank: number;
  action: { label: string; href: string; external?: boolean };
};

type Raw = {
  messages: { coach_id: string; client_id: string; sender_id: string; body: string; kind: string; created_at: string }[];
  withDiet: Set<string>;
  withWorkout: Set<string>;
  firstOrder: Map<string, string>;
  play: { purchase_token: string; user_id: string; state: string; updated_at: string }[];
  orders: { id: string; user_id: string; total_inr: number; created_at: string }[];
  foods: { id: string; user_id: string; query: string; created_at: string }[];
  notes: { id: string; user_id: string; body: string; follow_up_on: string }[];
  feedback: { id: string; user_id: string; message: string | null; created_at: string }[];
};

type Queue = { items: QueueItem[]; loading: boolean; error: string | null; reload: () => Promise<void>; hide: (key: string) => void; hidden: number; showHidden: () => void };
const Ctx = createContext<Queue>({ items: [], loading: true, error: null, reload: async () => {}, hide: () => {}, hidden: 0, showHidden: () => {} });
export const useQueue = () => useContext(Ctx);

const HIDE_KEY = 'admin_hidden_v1';
const WEEK = 7 * 86400000;
function readHidden(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(HIDE_KEY) ?? '{}') as Record<string, number>;
    return Object.fromEntries(Object.entries(all).filter(([, until]) => until > Date.now()));
  } catch {
    return {};
  }
}

export function QueueProvider({ children }: { children: ReactNode }) {
  const dir = useDirectory();
  const [raw, setRaw] = useState<Raw | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(readHidden);
  const loadedAt = useRef(0);

  const reload = useCallback(async () => {
    loadedAt.current = Date.now();
    const since = new Date(Date.now() - 45 * 86400000).toISOString();
    try {
      const [messages, diets, workouts, orders, play, store, foods, notes, feedback] = await Promise.all([
        supabase.from('coach_messages').select('coach_id, client_id, sender_id, body, kind, created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(1000),
        fetchAll<{ user_id: string }>((a, b) => supabase.from('diet_plans').select('user_id').order('id').range(a, b)),
        fetchAll<{ client_id: string }>((a, b) => supabase.from('workout_plans').select('client_id').order('id').range(a, b)),
        fetchAll<{ user_id: string; created_at: string }>((a, b) => supabase.from('payment_orders').select('user_id, created_at').order('created_at').range(a, b)),
        supabase.from('play_subscriptions').select('purchase_token, user_id, state, updated_at').in('state', ['SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_ON_HOLD']),
        supabase.from('supplement_orders').select('id, user_id, total_inr, created_at').eq('status', 'placed').order('created_at'),
        supabase.from('food_requests').select('id, user_id, query, created_at').eq('status', 'open').order('created_at'),
        supabase.from('admin_notes').select('id, user_id, body, follow_up_on').is('done_at', null).lte('follow_up_on', isoDay()).order('follow_up_on'),
        supabase.from('feedback').select('id, user_id, message, created_at').eq('kind', 'general').gte('created_at', new Date(Date.now() - WEEK).toISOString()).order('created_at', { ascending: false }),
      ]);
      const failed = messages.error ?? play.error ?? store.error ?? foods.error ?? feedback.error; // notes may not exist yet (0114)
      if (failed) throw new Error(failed.message);
      const firstOrder = new Map<string, string>();
      for (const o of orders) if (!firstOrder.has(o.user_id)) firstOrder.set(o.user_id, o.created_at);
      setRaw({
        messages: messages.data ?? [],
        withDiet: new Set(diets.map((d) => d.user_id)),
        withWorkout: new Set(workouts.map((w) => w.client_id)),
        firstOrder,
        play: play.data ?? [],
        orders: store.data ?? [],
        foods: foods.data ?? [],
        notes: notes.data ?? [],
        feedback: feedback.data ?? [],
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void reload();
    // Fresh again when the tab comes back into view, at most every two minutes.
    const back = () => document.visibilityState === 'visible' && Date.now() - loadedAt.current > 120000 && void reload();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [reload]);

  const all = useMemo(() => {
    if (!raw || dir.loading) return [];
    const items: QueueItem[] = [];
    const page = (id: string, tab?: string) => href('members', id, tab);
    const reach = (m: Profile, tab?: string): QueueItem['action'] => {
      const wa = whatsapp(m.phone);
      return wa ? { label: 'WhatsApp', href: wa, external: true } : { label: 'Open', href: page(m.id, tab) };
    };

    const seen = new Set<string>();
    for (const m of raw.messages) {
      const key = `${m.coach_id}:${m.client_id}`;
      if (seen.has(key)) continue; // newest first: the first one is the last word
      seen.add(key);
      if (m.sender_id !== m.client_id) continue;
      const h = hoursSince(m.created_at);
      items.push({
        key: `reply:${key}:${m.created_at}`, group: 'reply', icon: 'chats', tone: h >= 24 ? 'bad' : 'warn',
        title: `${dir.nameOf(m.client_id)} is waiting for ${dir.nameOf(m.coach_id)}`,
        detail: m.kind === 'voice' ? 'Voice note' : m.kind === 'image' ? 'Photo' : m.kind === 'form_clip' ? 'Form clip' : m.body,
        when: waited(h), late: h >= 24, rank: h >= 24 ? 10 : 40, action: { label: 'Reply', href: href('chats', key) },
      });
    }

    for (const m of dir.members) {
      if (m.plan === 'free') continue;
      const missing = [!raw.withDiet.has(m.id) && 'diet', !raw.withWorkout.has(m.id) && 'workout'].filter(Boolean);
      if (missing.length) {
        const h = hoursSince(raw.firstOrder.get(m.id) ?? m.created_at);
        items.push({
          key: `plan:${m.id}`, group: 'plan', icon: 'workouts', tone: h >= FIRST_PLAN_HOURS ? 'bad' : 'warn',
          title: `${dir.nameOf(m.id)} has no ${missing.join(' or ')} plan yet`,
          detail: `${PLAN_LABELS[m.plan]} member. First plans are due within ${FIRST_PLAN_HOURS} hours.`,
          when: waited(h), late: h >= FIRST_PLAN_HOURS, rank: h >= FIRST_PLAN_HOURS ? 12 : 42, action: { label: 'Give a plan', href: page(m.id, 'plans') },
        });
      }
      const d = daysUntil(m.plan_expires_at);
      if (d !== null && d <= 7) {
        items.push({
          key: `renewal:${m.id}:${m.plan_expires_at}`, group: 'renewal', icon: 'money', tone: d < 0 ? 'bad' : 'warn',
          title: d < 0 ? `${dir.nameOf(m.id)}'s ${PLAN_LABELS[m.plan]} plan has ended` : `${dir.nameOf(m.id)}'s ${PLAN_LABELS[m.plan]} plan ends ${d === 0 ? 'today' : `in ${count(d, 'day')}`}`,
          detail: 'Ask about renewing', when: d < 0 ? `${count(-d, 'day')} ago` : d === 0 ? 'Today' : count(d, 'day'), late: d <= 0, rank: 30 + d / 10, action: reach(m),
        });
      }
      if (!dir.linkByClient.has(m.id)) {
        items.push({
          key: `coach:${m.id}`, group: 'coach', icon: 'coaches', tone: 'warn', title: `${dir.nameOf(m.id)} has no coach`,
          detail: `${PLAN_LABELS[m.plan]} member`, when: '', late: false, rank: 45, action: { label: 'Choose a coach', href: page(m.id) },
        });
      }
    }

    for (const n of raw.notes) {
      const late = n.follow_up_on < isoDay();
      items.push({
        key: `note:${n.id}`, group: 'note', icon: 'note', tone: late ? 'bad' : 'warn', title: `Follow up with ${dir.nameOf(n.user_id)}`,
        detail: n.body, when: late ? `${count(-(daysUntil(n.follow_up_on) ?? 0), 'day')} late` : 'Today', late, rank: late ? 15 : 20, action: { label: 'Open note', href: page(n.user_id, 'notes') },
      });
    }
    for (const p of raw.play) {
      items.push({
        key: `play:${p.purchase_token.slice(0, 24)}:${p.state}`, group: 'payment', icon: 'alert', tone: 'bad', title: `${dir.nameOf(p.user_id)}'s Google Play payment failed`,
        detail: p.state.endsWith('ON_HOLD') ? 'Their plan is on hold until they fix the payment in the Play Store' : 'Google is still trying. The plan stays on for now.',
        when: waited(hoursSince(p.updated_at)), late: true, rank: 14, action: { label: 'Open', href: page(p.user_id, 'money') },
      });
    }
    for (const o of raw.orders) {
      const h = hoursSince(o.created_at);
      items.push({
        key: `order:${o.id}`, group: 'order', icon: 'box', tone: h >= 48 ? 'bad' : 'warn', title: `${dir.nameOf(o.user_id)} ordered supplements`,
        detail: `${inr(o.total_inr)}, not handled yet`, when: waited(h), late: h >= 48, rank: h >= 48 ? 16 : 44, action: { label: 'See order', href: href('store') },
      });
    }
    for (const f of raw.foods) {
      items.push({
        key: `food:${f.id}`, group: 'food', icon: 'foods', tone: 'dim', title: `"${f.query}" is missing from the food list`,
        detail: `${dir.nameOf(f.user_id)} asked for it`, when: waited(hoursSince(f.created_at)), late: false, rank: 60, action: { label: 'Add food', href: href('foods') },
      });
    }
    for (const f of raw.feedback) {
      items.push({
        key: `feedback:${f.id}`, group: 'feedback', icon: 'feedback', tone: 'dim', title: `Feedback from ${dir.nameOf(f.user_id)}`,
        detail: f.message ?? '', when: waited(hoursSince(f.created_at)), late: false, rank: 55, action: { label: 'Read', href: href('feedback') },
      });
    }
    return items.sort((a, b) => a.rank - b.rank);
  }, [raw, dir]);

  const value = useMemo<Queue>(() => {
    const items = all.filter((i) => !hidden[i.key]);
    return {
      items,
      loading: !raw && !error,
      error,
      reload,
      hidden: all.length - items.length,
      hide: (key) => {
        const next = { ...readHidden(), [key]: Date.now() + WEEK };
        localStorage.setItem(HIDE_KEY, JSON.stringify(next));
        setHidden(next);
      },
      showHidden: () => {
        localStorage.removeItem(HIDE_KEY);
        setHidden({});
      },
    };
  }, [all, hidden, raw, error, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
