import type { Metadata } from 'next';

import { localeContext } from '@/lib/i18n/route';
import { StatsBody, statsMetadata } from '@/components/pages/stats';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return statsMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <StatsBody locale={locale} t={t} />;
}
