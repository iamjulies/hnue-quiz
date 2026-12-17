import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth';

export type Theme = 'light' | 'dark' | 'girl_in_love';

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
    if (saved === 'dark' || saved === 'light' || saved === 'girl_in_love') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  // Lock 'girl_in_love' exclusively to signed-in users once auth settles
  useEffect(() => {
    if (!authLoading && !user && theme === 'girl_in_love') {
      setThemeState('light');
    }
  }, [authLoading, user, theme]);

  const prevEffectiveThemeRef = useRef<Theme | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const effectiveTheme: Theme =
      theme === 'girl_in_love' && !authLoading && !user ? 'light' : theme;

    const prevTheme = prevEffectiveThemeRef.current;
    prevEffectiveThemeRef.current = effectiveTheme;

    root.classList.remove('dark', 'theme-love', 'theme-love-entering');
    let washTimer: number | undefined;

    if (effectiveTheme === 'dark') {
      root.classList.add('dark');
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
    if (next === 'girl_in_love' && !user) {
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
      return prev === 'light' ? 'dark' : prev === 'dark' ? 'girl_in_love' : 'light';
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
