import type { MetadataRoute } from 'next';

import { site } from '@/site.config';
import { guides } from '@/lib/guides';
import { languageAlternates, localePath, type Locale } from '@/lib/i18n/locales';
import { availableLocales } from '@/lib/i18n/messages';

type Page = {
  path: string;
  priority: number;
  changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
};

const staticPages: Page[] = [
  { path: '/', priority: 1, changeFrequency: 'weekly' },
  { path: '/stats', priority: 0.7, changeFrequency: 'hourly' },
  { path: '/guides', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/faq', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/about', priority: 0.5, changeFrequency: 'yearly' },
  { path: '/contact', priority: 0.4, changeFrequency: 'yearly' },
  { path: '/privacy', priority: 0.3, changeFrequency: 'yearly' },
  { path: '/terms', priority: 0.3, changeFrequency: 'yearly' },
];

/**
 * One entry per page per locale, each carrying the full hreflang map. Rooms are
 * absent by design: they are private, temporary and noindex in every language.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const locales = availableLocales();

  const forEveryLocale = (page: Page, lastModified: Date) =>
    locales.map((locale) => ({
      url: new URL(localePath(locale, page.path), site.domain).toString(),
      lastModified,
      changeFrequency: page.changeFrequency,
      priority: page.priority,
      alternates: {
        languages: languageAlternates(page.path, site.domain, locales) as Record<Locale | 'x-default', string>,
      },
    }));

  const now = new Date();
  const pages = staticPages.flatMap((page) => forEveryLocale(page, now));

  const guidePages = guides.flatMap((guide) =>
    forEveryLocale(
      { path: `/guides/${guide.slug}`, priority: 0.7, changeFrequency: 'monthly' },
      new Date(`${guide.date}T00:00:00Z`),
    ),
  );

  return [...pages, ...guidePages];
}
