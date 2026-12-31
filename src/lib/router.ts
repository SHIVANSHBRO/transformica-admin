// The address after "#" says which page is open, so a refresh, the back button
// and a bookmark all work: #/members, #/members/<id>/food, #/chats/<coach:client>

import { useSyncExternalStore } from 'react';

export type Route = { page: string; id: string | null; tab: string | null };

const parse = (hash: string): Route => {
  const [page, id, tab] = hash.replace(/^#\/?/, '').split('/').map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  return { page: page || 'today', id: id || null, tab: tab || null };
};

let current = parse(location.hash);
const listeners = new Set<() => void>();
addEventListener('hashchange', () => {
  const before = current;
  current = parse(location.hash);
  if (before.page !== current.page || before.id !== current.id) scrollTo(0, 0);
  listeners.forEach((l) => l());
});

export const href = (...parts: (string | null | undefined)[]) => `#/${parts.filter(Boolean).map((p) => encodeURIComponent(p!)).join('/')}`;
export const go = (...parts: (string | null | undefined)[]) => {
  location.hash = href(...parts);
};
export const useRoute = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current);
