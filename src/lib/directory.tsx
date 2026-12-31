// Every account, who coaches whom, emails and last activity: loaded once and
// shared by all pages, so a name or a coach never has to be asked for twice.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../supabase';
import { CoachLink, Profile, displayName } from '../types';
import { fetchAll } from './fetchAll';

export type Activity = { lastSeen: string | null; lastLogged: string | null; days28: number };

type Directory = {
  accounts: Profile[];
  members: Profile[];
  coaches: Profile[];
  byId: Map<string, Profile>;
  linkByClient: Map<string, CoachLink>;
  links: CoachLink[];
  emails: Map<string, string>;
  /** False until migration 0093 is in: no emails then. */
  hasEmails: boolean;
  /** Null until migration 0114 is in. */
  activity: Map<string, Activity> | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  patch: (id: string, p: Partial<Profile>) => void;
  nameOf: (id: string | null | undefined) => string;
};

const Ctx = createContext<Directory | null>(null);
export function useDirectory(): Directory {
  const d = useContext(Ctx);
  if (!d) throw new Error('useDirectory outside DirectoryProvider');
  return d;
}

/** Signup stores "there" when no name was given. */
export function personName(p: Pick<Profile, 'first_name' | 'last_name'>): string {
  const n = displayName(p).trim();
  return !n || n.toLowerCase() === 'there' ? 'No name' : n;
}

export function DirectoryProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<Profile[]>([]);
  const [links, setLinks] = useState<CoachLink[]>([]);
  const [emails, setEmails] = useState<Map<string, string>>(new Map());
  const [hasEmails, setHasEmails] = useState(true);
  const [activity, setActivity] = useState<Map<string, Activity> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const main = (async () => {
      try {
        const [profiles, linkRows] = await Promise.all([
          fetchAll<Profile>((a, b) => supabase.from('profiles').select('*').order('created_at', { ascending: false }).order('id').range(a, b)),
          fetchAll<CoachLink>((a, b) => supabase.from('coach_clients').select('*').order('id').range(a, b)),
        ]);
        setAccounts(profiles);
        setLinks(linkRows);
        setError(null);
      } catch (e) {
        // Said out loud: an empty list with no message looks like "no members".
        setError(e instanceof Error ? e.message : String(e));
      }
      setLoading(false);
    })();
    const extra = (async () => {
      try {
        const rows = await fetchAll<{ id: string; email: string | null }>((a, b) => supabase.rpc('admin_account_directory').range(a, b));
        setEmails(new Map(rows.filter((r) => r.email).map((r) => [r.id, r.email!])));
        setHasEmails(true);
      } catch {
        setHasEmails(false);
      }
    })();
    const seen = (async () => {
      try {
        const rows = await fetchAll<{ user_id: string; last_seen: string | null; last_logged: string | null; days_28: number }>((a, b) =>
          supabase.rpc('admin_member_activity').range(a, b)
        );
        setActivity(new Map(rows.map((r) => [r.user_id, { lastSeen: r.last_seen, lastLogged: r.last_logged, days28: r.days_28 }])));
      } catch {
        setActivity(null);
      }
    })();
    await Promise.all([main, extra, seen]);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo<Directory>(() => {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    return {
      accounts,
      members: accounts.filter((a) => a.role === 'client'),
      coaches: accounts.filter((a) => a.role === 'coach').sort((a, b) => personName(a).localeCompare(personName(b))),
      byId,
      links,
      linkByClient: new Map(links.map((l) => [l.client_id, l])),
      emails,
      hasEmails,
      activity,
      loading,
      error,
      reload,
      patch: (id, p) => setAccounts((all) => all.map((a) => (a.id === id ? { ...a, ...p } : a))),
      nameOf: (id) => {
        const p = id ? byId.get(id) : undefined;
        return p ? personName(p) : 'Deleted account';
      },
    };
  }, [accounts, links, emails, hasEmails, activity, loading, error, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
