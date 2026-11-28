import { notFound } from 'next/navigation';

import en from '@/messages/en.json';
import { guides } from '@/lib/guides';
import { GuideBody, guideMetadata, isGuideSlug } from '@/components/pages/guides';

type GuidePageProps = {
  params: Promise<{ slug: string }>;
};

export const dynamicParams = false;

export function generateStaticParams() {
  return guides.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: GuidePageProps) {
  const { slug } = await params;
  if (!isGuideSlug(slug)) return {};
  return guideMetadata('en', en, slug);
}

export default async function Page({ params }: GuidePageProps) {
  const { slug } = await params;
  if (!isGuideSlug(slug)) notFound();
  return <GuideBody locale="en" t={en} slug={slug} />;
}
