import { DEFAULT_LOCALE, type Locale } from './locales';

import en from '@/messages/en.json';

/**
 * The shape of every message file. `en` is the source of truth: if a key is
 * added there, every other locale has to add it too or `bun run i18n:check`
 * fails, which is the only way a translation file stays honest over time.
 */
export type Messages = typeof en;

/**
 * Translated locales. Adding a language is one line here and one file in
 * `messages/`. A locale with no entry falls back to English and is not
 * advertised anywhere — no route, no hreflang, no sitemap entry.
 */
export const TRANSLATIONS: Partial<Record<Locale, () => Promise<Messages>>> = {
  zh: () => import('@/messages/zh.json').then((module) => module.default as Messages),
  hi: () => import('@/messages/hi.json').then((module) => module.default as Messages),
  es: () => import('@/messages/es.json').then((module) => module.default as Messages),
  ar: () => import('@/messages/ar.json').then((module) => module.default as Messages),
  fr: () => import('@/messages/fr.json').then((module) => module.default as Messages),
  bn: () => import('@/messages/bn.json').then((module) => module.default as Messages),
  pt: () => import('@/messages/pt.json').then((module) => module.default as Messages),
  id: () => import('@/messages/id.json').then((module) => module.default as Messages),
  ur: () => import('@/messages/ur.json').then((module) => module.default as Messages),
  ru: () => import('@/messages/ru.json').then((module) => module.default as Messages),
  de: () => import('@/messages/de.json').then((module) => module.default as Messages),
};

/** Locales this build can actually serve, default first. */
export function availableLocales(): Locale[] {
  return [DEFAULT_LOCALE, ...(Object.keys(TRANSLATIONS) as Locale[])];
}

/**
 * Load a locale's messages, falling back to English. Callers that must not fall
 * back (the routes) check `availableLocales()` first.
 */
export async function getMessages(locale: Locale): Promise<Messages> {
  if (locale === DEFAULT_LOCALE) return en;
  const load = TRANSLATIONS[locale];
  return load ? load() : en;
}

/** True when this build has a real translation, not a fallback. */
export function isTranslated(locale: Locale): boolean {
  return locale === DEFAULT_LOCALE || locale in TRANSLATIONS;
}
