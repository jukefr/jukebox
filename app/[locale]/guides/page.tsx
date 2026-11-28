import type { Metadata } from 'next';
import { localeContext } from '@/lib/i18n/route';
import { GuidesBody, guidesMetadata } from '@/components/pages/guides';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return guidesMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <GuidesBody locale={locale} t={t} />;
}
