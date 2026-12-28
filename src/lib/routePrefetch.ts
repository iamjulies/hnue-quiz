export const routeLoaders = {
  notes: () => import('../pages/NotesPage'),
  create: () => import('../pages/CreateQuizPage'),
  quiz: () => import('../pages/QuizPage'),
  arena: () => import('../pages/ArenaPage'),
  omr: () => import('../pages/OmrScanPage'),
  dashboard: () => import('../pages/DashboardPage'),
  publicProfile: () => import('../pages/PublicProfilePage'),
  leaderboard: () => import('../pages/LeaderboardPage'),
  gpa: () => import('../pages/GpaCalculatorPage'),
  disclaimer: () => import('../pages/DisclaimerPage'),
  about: () => import('../pages/AboutPage'),
  privacy: () => import('../pages/PrivacyPage'),
  contact: () => import('../pages/ContactPage'),
  changelog: () => import('../pages/ChangelogPage'),
} as const;

export type RouteLoaderKey = keyof typeof routeLoaders;

const prefetchedKeys = new Set<RouteLoaderKey>();

function prefetchByKey(key: RouteLoaderKey): void {
  if (prefetchedKeys.has(key)) return;
  prefetchedKeys.add(key);
  routeLoaders[key]().catch(() => {
    prefetchedKeys.delete(key);
  });
}

export function prefetchRoute(path: string): void {
  const clean = path.split(/[?#]/)[0];
  if (clean.startsWith('/notes')) {
    prefetchByKey('notes');
  } else if (clean.startsWith('/create') || clean.startsWith('/edit')) {
    prefetchByKey('create');
  } else if (clean.startsWith('/omr')) {
    prefetchByKey('omr');
  } else if (clean.startsWith('/leaderboard')) {
    prefetchByKey('leaderboard');
  } else if (clean.startsWith('/gpa')) {
    prefetchByKey('gpa');
  } else if (clean === '/dashboard' || clean === '/user/profile') {
    prefetchByKey('dashboard');
  } else if (clean.startsWith('/user/')) {
    prefetchByKey('publicProfile');
  } else if (clean.startsWith('/quiz')) {
    prefetchByKey('quiz');
  } else if (clean.startsWith('/arena')) {
    prefetchByKey('arena');
  } else if (clean.startsWith('/disclaimer')) {
    prefetchByKey('disclaimer');
  } else if (clean.startsWith('/about')) {
    prefetchByKey('about');
  } else if (clean.startsWith('/privacy')) {
    prefetchByKey('privacy');
  } else if (clean.startsWith('/contact')) {
    prefetchByKey('contact');
  } else if (clean.startsWith('/changelog')) {
    prefetchByKey('changelog');
  }
}

export function getPrefetchHandlers(path: string) {
  const trigger = () => prefetchRoute(path);
  return {
    onMouseEnter: trigger,
    onFocus: trigger,
    onTouchStart: trigger,
  };
}

const MAIN_PREFETCH_KEYS: ReadonlyArray<RouteLoaderKey> = [
  'notes',
  'create',
  'leaderboard',
  'dashboard',
  'omr',
];

export function scheduleBackgroundPrefetch(): () => void {
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) {
    return () => {};
  }

  let idleId: number | null = null;
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  const runPrefetch = () => {
    for (const key of MAIN_PREFETCH_KEYS) {
      prefetchByKey(key);
    }
  };

  const timerId = window.setTimeout(() => {
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runPrefetch, { timeout: 2500 });
    } else {
      runPrefetch();
    }
  }, 1500);

  return () => {
    window.clearTimeout(timerId);
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
  };
}
