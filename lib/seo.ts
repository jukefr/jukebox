import type { Metadata } from 'next';

import { site } from '@/site.config';
import { availableLocales } from '@/lib/i18n/messages';
import {
  DEFAULT_LOCALE,
  LOCALE_INFO,
  languageAlternates,
  localePath,
  type Locale,
} from '@/lib/i18n/locales';

type PageMeta = {
  title: string;
  description: string;
  /**
   * The route without a locale prefix, e.g. "/guides/wifi-qr-code". The locale
   * path is applied here so every page gets its canonical URL right without
   * repeating the prefix logic at the call site.
   */
  path: string;
  locale?: Locale;
  /** Set to true for pages that must not be indexed. */
  noindex?: boolean;
  type?: 'website' | 'article';
};

/**
 * Builds a complete Metadata object: canonical URL, hreflang alternates, Open
 * Graph, Twitter card and a generated image at /og?title=...
 *
 * A page exists in every available locale, so the canonical always points at
 * the reader's own locale and `alternates.languages` lists all of them plus
 * `x-default`. That is what stops a French page competing with its English
 * original in search results.
 */
export function pageMetadata({
  title,
  description,
  path,
  locale = DEFAULT_LOCALE,
  noindex,
  type = 'website',
}: PageMeta): Metadata {
  const url = new URL(localePath(locale, path), site.domain).toString();
  const ogImage = `${site.domain}/og?title=${encodeURIComponent(title)}`;
  const locales = availableLocales();

  return {
    title,
    description,
    alternates: {
      canonical: url,
      languages: languageAlternates(path, site.domain, locales),
    },
    robots: noindex
      ? { index: false, follow: true }
      : { index: true, follow: true, 'max-image-preview': 'large' },
    openGraph: {
      type,
      url,
      title,
      description,
      siteName: site.name,
      locale: LOCALE_INFO[locale].ogLocale,
      // Tells crawlers which other language versions of this page exist, in
      // the same territory form that og:locale wants.
      alternateLocale: locales
        .filter((other) => other !== locale)
        .map((other) => LOCALE_INFO[other].ogLocale),
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}
