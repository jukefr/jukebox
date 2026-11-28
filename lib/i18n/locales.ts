/**
 * The locales this site can speak.
 *
 * `en` is the default and lives at the root of the domain, without a prefix, so
 * the site's existing URLs keep working. Every other locale lives under its own
 * prefix (`/fr`, `/de`, …).
 *
 * A locale is only *available* when `messages/<code>.json` exists — see
 * `availableLocales()`. An unavailable locale gets no route, no hreflang entry,
 * no sitemap entry and no place in the language switcher, so a site that has not
 * been translated yet does not advertise pages it cannot serve.
 *
 * The list is the twelve languages that together cover about 70% of the world's
 * speakers. Order is by speakers, which is also the order of the switcher.
 */
export const LOCALES = [
  'en',
  'zh',
  'hi',
  'es',
  'ar',
  'fr',
  'bn',
  'pt',
  'id',
  'ur',
  'ru',
  'de',
] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

type LocaleInfo = {
  /** Endonym: the language's own name, which is what a switcher should show. */
  label: string;
  /** English name, for documentation and alt text in the admin sense. */
  english: string;
  /** Text direction. Arabic and Urdu are the two the twelve include. */
  dir: 'ltr' | 'rtl';
  /** `og:locale` wants a territory, not just a language. */
  ogLocale: string;
};

export const LOCALE_INFO: Record<Locale, LocaleInfo> = {
  en: { label: 'English', english: 'English', dir: 'ltr', ogLocale: 'en_US' },
  zh: { label: '中文', english: 'Mandarin Chinese', dir: 'ltr', ogLocale: 'zh_CN' },
  hi: { label: 'हिन्दी', english: 'Hindi', dir: 'ltr', ogLocale: 'hi_IN' },
  es: { label: 'Español', english: 'Spanish', dir: 'ltr', ogLocale: 'es_ES' },
  ar: { label: 'العربية', english: 'Arabic', dir: 'rtl', ogLocale: 'ar_AR' },
  fr: { label: 'Français', english: 'French', dir: 'ltr', ogLocale: 'fr_FR' },
  bn: { label: 'বাংলা', english: 'Bengali', dir: 'ltr', ogLocale: 'bn_IN' },
  pt: { label: 'Português', english: 'Portuguese', dir: 'ltr', ogLocale: 'pt_BR' },
  id: { label: 'Bahasa Indonesia', english: 'Indonesian', dir: 'ltr', ogLocale: 'id_ID' },
  ur: { label: 'اردو', english: 'Urdu', dir: 'rtl', ogLocale: 'ur_PK' },
  ru: { label: 'Русский', english: 'Russian', dir: 'ltr', ogLocale: 'ru_RU' },
  de: { label: 'Deutsch', english: 'German', dir: 'ltr', ogLocale: 'de_DE' },
};

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export function localeInfo(locale: Locale): LocaleInfo {
  return LOCALE_INFO[locale];
}

/**
 * The path for a page in a locale. The default locale has no prefix, so `/` is
 * English and `/fr` is French; `/fr/faq` and `/faq` are the same page.
 */
export function localePath(locale: Locale, path = '/'): string {
  const clean = path === '/' ? '' : path.startsWith('/') ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return clean === '' ? '/' : clean;
  return `/${locale}${clean}`;
}

/**
 * The `hreflang` map for a page: every available locale plus `x-default`, which
 * points at the default locale. Written as absolute URLs because that is what
 * search engines want.
 */
export function languageAlternates(path: string, domain: string, locales: Locale[]) {
  const alternates: Record<string, string> = {};
  for (const locale of locales) {
    alternates[locale] = new URL(localePath(locale, path), domain).toString();
  }
  alternates['x-default'] = new URL(localePath(DEFAULT_LOCALE, path), domain).toString();
  return alternates;
}

/**
 * Turn a route's `params.locale` into a locale, or null when it is not one this
 * build can serve. Routes call this and `notFound()` on null, so `/xx` is a 404
 * rather than an English page under a wrong prefix.
 */
export function parseLocale(value: string | undefined): Locale | null {
  if (!value) return DEFAULT_LOCALE;
  return isLocale(value) ? value : null;
}
