import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import type { Messages } from '@/lib/i18n/messages';
import type { Locale } from '@/lib/i18n/locales';
import { pageMetadata } from '@/lib/seo';
import { fetchServerStats } from '@/lib/stats';
import { StatsDashboard } from '@/components/stats-dashboard';

export function statsMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.stats.metaTitle, { name: site.name }),
    description: t.stats.metaDescription,
    path: '/stats',
    locale,
  });
}

export async function StatsBody({ locale, t }: { locale: Locale; t: Messages }) {
  const initialStats = await fetchServerStats();
  return <StatsDashboard locale={locale} copy={t.stats} initialStats={initialStats} />;
}
