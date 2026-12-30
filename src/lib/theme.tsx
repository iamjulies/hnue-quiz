import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth';
import { syncBrandDocumentAssets } from './pageMeta';
import { useStudyTrack, type StudyTrack } from './studyTrack';

export type Theme =
  | 'light'
  | 'dark'
  | 'sour'
  | 'guts'
  | 'girl_in_love'
  | 'z'
  | 'ctrl'
  | 'sos'
  | 'petal'
  | 'christmas'
  | 'tet';

export interface ThemeDefinition {
  id: Theme;
  label: string;
  group: 'standard' | 'olivia' | 'sza' | 'ariana' | 'festive';
  dots: [string, string];
  membersOnly: boolean;
}

export const THEME_DEFINITIONS: ThemeDefinition[] = [
  {
    id: 'light',
    label: 'Sáng',
    group: 'standard',
    dots: ['#ffffff', '#4f46e5'],
    membersOnly: false,
  },
  {
    id: 'dark',
    label: 'Tối',
    group: 'standard',
    dots: ['#0f172a', '#6366f1'],
    membersOnly: false,
  },
  {
    id: 'sour',
    label: 'SOUR',
    group: 'olivia',
    dots: ['#ede9fe', '#7c3aed'],
    membersOnly: true,
  },
  {
    id: 'guts',
    label: 'GUTS (spilled)',
    group: 'olivia',
    dots: ['#17092b', '#e11d48'],
    membersOnly: true,
  },
  {
    id: 'girl_in_love',
    label: 'a girl so in love',
    group: 'olivia',
    dots: ['#ec4899', '#38bdf8'],
    membersOnly: true,
  },
  {
    id: 'z',
    label: 'Z',
    group: 'sza',
    dots: ['#ebdadd', '#9d4e63'],
    membersOnly: true,
  },
  {
    id: 'ctrl',
    label: 'Ctrl',
    group: 'sza',
    dots: ['#f3f1e7', '#16a34a'],
    membersOnly: true,
  },
  {
    id: 'sos',
    label: 'SOS',
    group: 'sza',
    dots: ['#061121', '#38bdf8'],
    membersOnly: true,
  },
  {
    id: 'petal',
    label: 'petal',
    group: 'ariana',
    dots: ['#18181b', '#d93870'],
    membersOnly: true,
  },
  {
    id: 'christmas',
    label: "Noel '26",
    group: 'festive',
    dots: ['#0b1d26', '#e11d48'],
    membersOnly: true,
  },
  {
    id: 'tet',
    label: "Tết '27",
    group: 'festive',
    dots: ['#24070d', '#fbbf24'],
    membersOnly: true,
  },
];

const MEMBERS_ONLY_THEMES: ReadonlySet<Theme> = new Set<Theme>(
  THEME_DEFINITIONS.filter((item) => item.membersOnly).map((item) => item.id),
);

export const OLIVIA_ERA_THEMES: ReadonlySet<Theme> = new Set<Theme>(
  THEME_DEFINITIONS.filter((item) => item.group === 'olivia').map((item) => item.id),
);

export function isMembersOnlyTheme(theme: Theme): boolean {
  return MEMBERS_ONLY_THEMES.has(theme);
}

export function isOliviaEraTheme(theme: Theme): boolean {
  return OLIVIA_ERA_THEMES.has(theme);
}

export function isDarkTheme(theme: Theme): boolean {
  return (
    theme === 'dark' ||
    theme === 'guts' ||
    theme === 'sos' ||
    theme === 'christmas' ||
    theme === 'tet'
  );
}

export function getThemePreviewDots(
  opt: ThemeDefinition,
  trackOrIsThpt: boolean | StudyTrack,
): [string, string] {
  const track: StudyTrack =
    typeof trackOrIsThpt === 'boolean' ? (trackOrIsThpt ? 'thpt' : 'university') : trackOrIsThpt;
  if (track === 'thpt' && opt.id === 'light') {
    return ['#6d28d9', '#f5b963'];
  }
  if (track === 'thpt' && opt.id === 'dark') {
    return ['#1b0b4f', '#fcd38d'];
  }
  if (track === 'english' && opt.id === 'light') {
    return ['#065F46', '#FCD38D'];
  }
  if (track === 'english' && opt.id === 'dark') {
    return ['#043D2D', '#6EE7B7'];
  }
  return opt.dots;
}

function isValidTheme(value: string | null): value is Theme {
  return Boolean(value && THEME_DEFINITIONS.some((item) => item.id === value));
}

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => boolean;
  reduceGlass: boolean;
  setReduceGlass: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = 'hnue-theme';
const REDUCE_GLASS_STORAGE_KEY = 'hnue-reduce-glass';

export function readReduceGlassSetting(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(REDUCE_GLASS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, loading: authLoading } = useAuth();
  const { studyTrack } = useStudyTrack(profile?.school);

  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isValidTheme(saved)) {
      return saved;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  // Lock member-only Era themes exclusively to signed-in users once auth settles
  useEffect(() => {
    if (!authLoading && !user && isMembersOnlyTheme(theme)) {
      setThemeState('light');
    }
  }, [authLoading, user, theme]);

  const prevEffectiveThemeRef = useRef<Theme | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const effectiveTheme: Theme =
      isMembersOnlyTheme(theme) && !authLoading && !user ? 'light' : theme;

    const prevTheme = prevEffectiveThemeRef.current;
    prevEffectiveThemeRef.current = effectiveTheme;

    root.classList.remove(
      'dark',
      'brand-thpt',
      'brand-thpt-standard',
      'brand-english',
      'brand-english-standard',
      'theme-love',
      'theme-love-entering',
      'theme-sour',
      'theme-guts',
      'theme-z',
      'theme-ctrl',
      'theme-sos',
      'theme-petal',
      'theme-christmas',
      'theme-tet',
    );
    let washTimer: number | undefined;

    if (studyTrack === 'thpt') {
      root.classList.add('brand-thpt');
      if (effectiveTheme === 'light' || effectiveTheme === 'dark') {
        root.classList.add('brand-thpt-standard');
      }
    } else if (studyTrack === 'english') {
      root.classList.add('brand-english');
      if (effectiveTheme === 'light' || effectiveTheme === 'dark') {
        root.classList.add('brand-english-standard');
      }
    }

    if (effectiveTheme === 'dark') {
      root.classList.add('dark');
    } else if (effectiveTheme === 'guts') {
      root.classList.add('dark', 'theme-guts');
    } else if (effectiveTheme === 'sos') {
      root.classList.add('dark', 'theme-sos');
    } else if (effectiveTheme === 'christmas') {
      root.classList.add('dark', 'theme-christmas');
    } else if (effectiveTheme === 'tet') {
      root.classList.add('dark', 'theme-tet');
    } else if (effectiveTheme === 'sour') {
      root.classList.add('theme-sour');
    } else if (effectiveTheme === 'z') {
      root.classList.add('theme-z');
    } else if (effectiveTheme === 'ctrl') {
      root.classList.add('theme-ctrl');
    } else if (effectiveTheme === 'petal') {
      root.classList.add('theme-petal');
    } else if (effectiveTheme === 'girl_in_love') {
      root.classList.add('theme-love');
      if (prevTheme !== null && prevTheme !== 'girl_in_love') {
        root.classList.add('theme-love-entering');
        washTimer = window.setTimeout(() => {
          root.classList.remove('theme-love-entering');
        }, 950);
      }
    }
    syncBrandDocumentAssets(studyTrack, isDarkTheme(effectiveTheme));
    localStorage.setItem(STORAGE_KEY, effectiveTheme);
    return () => {
      if (washTimer) window.clearTimeout(washTimer);
    };
  }, [theme, user, authLoading, studyTrack]);

  const setTheme = (next: Theme): boolean => {
    if (isMembersOnlyTheme(next) && !user) {
      return false;
    }
    setThemeState(next);
    return true;
  };

  const toggleTheme = () =>
    setThemeState((prev) => {
      if (!user) {
        return prev === 'dark' ? 'light' : 'dark';
      }
      const order: Theme[] = [
        'light',
        'dark',
        'sour',
        'guts',
        'girl_in_love',
        'z',
        'ctrl',
        'sos',
        'petal',
        'christmas',
        'tet',
      ];
      const idx = order.indexOf(prev);
      return order[(idx + 1) % order.length];
    });

  const [reduceGlass, setReduceGlassState] = useState<boolean>(() => readReduceGlassSetting());

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('hnue-reduce-glass', reduceGlass);
    try {
      localStorage.setItem(REDUCE_GLASS_STORAGE_KEY, reduceGlass ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [reduceGlass]);

  const setReduceGlass = (enabled: boolean) => {
    setReduceGlassState(Boolean(enabled));
  };

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, setTheme, reduceGlass, setReduceGlass }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
