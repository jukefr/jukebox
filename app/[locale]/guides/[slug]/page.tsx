import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { guides } from '@/lib/guides';
import { localeContext } from '@/lib/i18n/route';
import { GuideBody, guideMetadata, isGuideSlug } from '@/components/pages/guides';

type GuidePageProps = {
  params: Promise<{ locale: string; slug: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return guides.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  const { slug } = await params;
  if (!isGuideSlug(slug)) return {};
  return guideMetadata(locale, t, slug);
}

export default async function Page({ params }: GuidePageProps) {
  const { locale, t } = await localeContext(params);
  const { slug } = await params;
  if (!isGuideSlug(slug)) notFound();
  return <GuideBody locale={locale} t={t} slug={slug} />;
}
