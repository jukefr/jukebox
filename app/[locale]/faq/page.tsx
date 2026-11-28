import type { Metadata } from 'next';
import { localeContext } from '@/lib/i18n/route';
import { FaqBody, faqMetadata } from '@/components/pages/faq';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return faqMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <FaqBody locale={locale} t={t} />;
}
