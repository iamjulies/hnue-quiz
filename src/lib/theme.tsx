import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth';

export type Theme = 'light' | 'dark' | 'sour' | 'guts' | 'girl_in_love';

export const OLIVIA_ERA_THEMES: ReadonlySet<Theme> = new Set<Theme>([
  'sour',
  'guts',
  'girl_in_love',
]);

export function isOliviaEraTheme(theme: Theme): boolean {
  return OLIVIA_ERA_THEMES.has(theme);
}

export interface ThemeDefinition {
  id: Theme;
  label: string;
  group: 'standard' | 'olivia';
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
];

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => boolean;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = 'hnue-theme';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();

  const [theme, setThemeState] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = localStorage.getItem(STORAGE_KEY);
    if (
      saved === 'dark' ||
      saved === 'light' ||
      saved === 'sour' ||
      saved === 'guts' ||
      saved === 'girl_in_love'
    ) {
      return saved;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  // Lock Olivia Eras exclusively to signed-in users once auth settles
  useEffect(() => {
    if (!authLoading && !user && isOliviaEraTheme(theme)) {
      setThemeState('light');
    }
  }, [authLoading, user, theme]);

  const prevEffectiveThemeRef = useRef<Theme | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const effectiveTheme: Theme =
      isOliviaEraTheme(theme) && !authLoading && !user ? 'light' : theme;

    const prevTheme = prevEffectiveThemeRef.current;
    prevEffectiveThemeRef.current = effectiveTheme;

    root.classList.remove('dark', 'theme-love', 'theme-love-entering', 'theme-sour', 'theme-guts');
    let washTimer: number | undefined;

    if (effectiveTheme === 'dark') {
      root.classList.add('dark');
    } else if (effectiveTheme === 'guts') {
      root.classList.add('dark', 'theme-guts');
    } else if (effectiveTheme === 'sour') {
      root.classList.add('theme-sour');
    } else if (effectiveTheme === 'girl_in_love') {
      root.classList.add('theme-love');
      if (prevTheme !== null && prevTheme !== 'girl_in_love') {
        root.classList.add('theme-love-entering');
        washTimer = window.setTimeout(() => {
          root.classList.remove('theme-love-entering');
        }, 950);
      }
    }
    localStorage.setItem(STORAGE_KEY, effectiveTheme);
    return () => {
      if (washTimer) window.clearTimeout(washTimer);
    };
  }, [theme, user, authLoading]);

  const setTheme = (next: Theme): boolean => {
    if (isOliviaEraTheme(next) && !user) {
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
      if (prev === 'light') return 'dark';
      if (prev === 'dark') return 'sour';
      if (prev === 'sour') return 'guts';
      if (prev === 'guts') return 'girl_in_love';
      return 'light';
    });

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
