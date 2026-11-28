import type { Locale } from './locales';

/**
 * Dates and numbers, in the reader's own conventions. `Intl` is in every
 * runtime we target, so there is no formatting library and no locale data to
 * ship.
 */

const DATE_LOCALES: Partial<Record<Locale, string>> = {
  en: 'en-GB',
  zh: 'zh-CN',
  hi: 'hi-IN',
  es: 'es-ES',
  ar: 'ar',
  fr: 'fr-FR',
  bn: 'bn-IN',
  pt: 'pt-BR',
  id: 'id-ID',
  ur: 'ur-PK',
  ru: 'ru-RU',
  de: 'de-DE',
};

export function intlLocale(locale: Locale): string {
  return DATE_LOCALES[locale] ?? locale;
}

/** A long date: "28 November 2026", "28. November 2026", "٢٨ نوفمبر ٢٠٢٦". */
export function formatDate(locale: Locale, iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(intlLocale(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** A count with the reader's grouping: 1,024 in English, 1 024 in French. */
export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(value);
}
