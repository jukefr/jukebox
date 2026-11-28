import type { Metadata } from 'next';
import { localeContext } from '@/lib/i18n/route';
import { HomeBody, homeMetadata } from '@/components/pages/home';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return homeMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <HomeBody locale={locale} t={t} />;
}
