'use client';

import { useSyncExternalStore } from 'react';

import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  toggleTheme,
} from '@/lib/theme';

export type ThemeCopy = {
  darkMode: string;
  switchToDark: string;
  switchToLight: string;
};

export function ThemeToggle({
  copy,
  variant = 'header',
}: {
  copy: ThemeCopy;
  variant?: 'header' | 'room';
}) {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const isDark = theme === 'dark';
  const size = variant === 'room' ? 16 : 18;

  return (
    <button
      type="button"
      className={variant === 'room' ? 'theme-toggle theme-toggle--room' : 'theme-toggle'}
      data-theme-toggle=""
      aria-label={copy.darkMode}
      aria-pressed={isDark}
      title={isDark ? copy.switchToLight : copy.switchToDark}
      onClick={() => toggleTheme()}
    >
      <svg
        className="theme-toggle__icon theme-toggle__icon--moon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
      </svg>
      <svg
        className="theme-toggle__icon theme-toggle__icon--sun"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </svg>
    </button>
  );
}
