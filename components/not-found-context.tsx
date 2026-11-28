'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { Locale } from '@/lib/i18n/locales';

export type NotFoundCopy = {
  eyebrow: string;
  title: string;
  lede: string;
  home: string;
  guides: string;
};

/**
 * `not-found.tsx` receives no params, so it cannot look up the locale of the
 * URL that failed. The shell knows the locale, because the layout does, so it
 * hands down the one namespace the 404 needs. Only these five strings reach the
 * browser; the rest of the catalogue stays on the server.
 */
const NotFoundContext = createContext<{ locale: Locale; copy: NotFoundCopy } | null>(null);

export function NotFoundProvider({
  locale,
  copy,
  children,
}: {
  locale: Locale;
  copy: NotFoundCopy;
  children: ReactNode;
}) {
  return <NotFoundContext.Provider value={{ locale, copy }}>{children}</NotFoundContext.Provider>;
}

export function useNotFound() {
  const value = useContext(NotFoundContext);
  if (!value) throw new Error('useNotFound must be used inside the site shell');
  return value;
}
