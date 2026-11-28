import type { Metadata } from 'next';
import { localeContext } from '@/lib/i18n/route';
import { AboutBody, aboutMetadata } from '@/components/pages/about';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return aboutMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <AboutBody locale={locale} t={t} />;
}
