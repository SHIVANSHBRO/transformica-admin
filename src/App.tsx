import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { DirectoryProvider } from './lib/directory';
import { QueueProvider, useQueue } from './lib/queue';
import { href, useRoute } from './lib/router';
import { Icon, type IconName } from './ui/Icon';
import { LogoMark } from './ui/Logo';
import { Palette } from './ui/Palette';
import { HeadToolsProvider, KitProvider } from './ui/kit';
import { Today } from './pages/Today';
import { Members } from './pages/Members';
import { Member } from './pages/Member';
import { Coaches } from './pages/Coaches';
import { Chats } from './pages/Chats';
import { Feedback } from './pages/Feedback';
import { Money } from './pages/Money';
import { Store } from './pages/Store';
import { WorkoutPlans } from './pages/WorkoutPlans';
import { DietPlans } from './pages/DietPlans';
import { Challenges } from './pages/Challenges';
import { Exercises } from './pages/Exercises';
import { Recipes } from './pages/Recipes';
import { Foods } from './pages/Foods';
import { Learn } from './pages/Learn';
import { Content } from './pages/Content';
import { Settings } from './pages/Settings';

type PageDef = { key: string; label: string; icon: IconName; view: () => JSX.Element };
const GROUPS: { title: string; pages: PageDef[] }[] = [
  { title: '', pages: [{ key: 'today', label: 'Today', icon: 'today', view: Today }] },
  {
    title: 'People',
    pages: [
      { key: 'members', label: 'Members', icon: 'members', view: Members },
      { key: 'chats', label: 'Chats', icon: 'chats', view: Chats },
      { key: 'coaches', label: 'Coaches', icon: 'coaches', view: Coaches },
      { key: 'feedback', label: 'Feedback', icon: 'feedback', view: Feedback },
    ],
  },
  {
    title: 'Business',
    pages: [
      { key: 'money', label: 'Money', icon: 'money', view: Money },
      { key: 'store', label: 'Store', icon: 'store', view: Store },
    ],
  },
  {
    title: 'Plans',
    pages: [
      { key: 'workouts', label: 'Workout plans', icon: 'workouts', view: WorkoutPlans },
      { key: 'diets', label: 'Diet plans', icon: 'diets', view: DietPlans },
      { key: 'challenges', label: 'Challenges', icon: 'challenges', view: Challenges },
    ],
  },
  {
    title: 'Library',
    pages: [
      { key: 'exercises', label: 'Exercises', icon: 'exercises', view: Exercises },
      { key: 'recipes', label: 'Recipes', icon: 'recipes', view: Recipes },
      { key: 'foods', label: 'Foods', icon: 'foods', view: Foods },
      { key: 'learn', label: 'Learn', icon: 'learn', view: Learn },
      { key: 'content', label: 'App content', icon: 'app', view: Content },
    ],
  },
  { title: '', pages: [{ key: 'settings', label: 'Settings', icon: 'settings', view: Settings }] },
];
const PAGES = GROUPS.flatMap((g) => g.pages);

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const userId = session?.user.id ?? null;

  useEffect(() => {
    // Always resolve booting, even if auth init fails: otherwise the panel is
    // stuck on a blank screen with no clue why.
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch((e: unknown) => setBootError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBooting(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setRole(null);
    if (!userId) return;
    // A failed lookup falls through to "not an admin", never a blank screen.
    supabase.from('profiles').select('role').eq('id', userId).maybeSingle().then(
      ({ data }) => setRole(data?.role ?? 'unknown'),
      () => setRole('unknown')
    );
  }, [userId]);

  if (bootError) {
    return (
      <Door>
        <div className="error-box">The server can't be reached: {bootError}</div>
        <button className="btn" onClick={() => location.reload()}>Try again</button>
      </Door>
    );
  }
  if (booting || (session && role === null)) return <Door><p className="muted" role="status">Opening the panel</p></Door>;
  if (!session) return <Login />;
  if (role !== 'admin') {
    return (
      <Door>
        <div className="error-box">{session.user.email ?? 'This account'} isn't an admin. Sign in with the owner's account.</div>
        <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </Door>
    );
  }

  return (
    <KitProvider>
      <DirectoryProvider>
        <QueueProvider>
          <Frame email={session.user.email ?? ''} />
        </QueueProvider>
      </DirectoryProvider>
    </KitProvider>
  );
}

function Frame({ email }: { email: string }) {
  const route = useRoute();
  const queue = useQueue();
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  const page = PAGES.find((p) => p.key === route.page) ?? PAGES[0];
  const View = page.key === 'members' && route.id ? Member : page.view;

  useEffect(() => setMenu(false), [route]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') (e.preventDefault(), setFinding(true));
      if (e.key === 'Escape') setMenu(false);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const count = (key: string) => {
    if (key === 'today') return queue.items.filter((i) => i.tone !== 'dim').length;
    const group = { chats: 'reply', store: 'order', foods: 'food' }[key];
    return group ? queue.items.filter((i) => i.group === group).length : 0;
  };

  const tools = useMemo(
    () => (
      <button className="find" onClick={() => setFinding(true)}>
        <Icon name="search" size={16} />Find a member<kbd>Ctrl K</kbd>
      </button>
    ),
    []
  );

  return (
    <div className="app">
      <aside className={`side${menu ? ' open' : ''}`}>
        <a className="side-brand" href={href('today')}>
          <LogoMark size={38} light />
          <div><b>Transformica</b><span>Admin</span></div>
        </a>
        <nav aria-label="Pages">
          {GROUPS.map((g, i) => (
            <div className="side-group" key={i} style={i === 0 ? { marginTop: 0 } : undefined}>
              {g.title && <h2>{g.title}</h2>}
              {g.pages.map((p) => (
                <a key={p.key} href={href(p.key)} className={`side-link${p === page ? ' on' : ''}`} aria-current={p === page ? 'page' : undefined}>
                  <Icon name={p.icon} />
                  {p.label}
                  {count(p.key) > 0 && <span className="side-count" aria-label={`${count(p.key)} waiting`}>{count(p.key)}</span>}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who" title={email}>{email}</div>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </aside>
      {menu && <button className="side-shade" aria-label="Close menu" onClick={() => setMenu(false)} />}

      <main className="main">
        <div className="bar">
          <button onClick={() => setMenu(true)} aria-label="Menu"><Icon name="menu" size={22} /></button>
          <LogoMark size={28} light />
          <b style={{ flex: 1 }}>Transformica</b>
          <button onClick={() => setFinding(true)} aria-label="Search"><Icon name="search" size={21} /></button>
        </div>
        <div className="main-in">
          <HeadToolsProvider value={tools}>
            <View key={route.page === 'members' ? route.id ?? 'list' : route.page} />
          </HeadToolsProvider>
        </div>
      </main>
      {finding && <Palette pages={PAGES} onClose={() => setFinding(false)} />}
    </div>
  );
}

function Door({ children }: { children: React.ReactNode }) {
  return (
    <div className="login-wrap">
      <div className="login-mark"><LogoMark size={380} light /></div>
      <div className="login-side">
        <div className="login">
          <div>
            <h1>Transformica</h1>
            <p className="muted">Admin panel</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return setError('Enter your email and password');
    setError(null);
    setBusy(true);
    const { error: failed } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (failed) setError(/invalid login/i.test(failed.message) ? "That email and password don't match" : failed.message);
  }

  return (
    <Door>
      <form onSubmit={submit} className="stack" style={{ gap: 14 }}>
        <label className="field">Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
        <label className="field">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
      </form>
    </Door>
  );
}
