import type { Metadata } from 'next';
import { localeContext } from '@/lib/i18n/route';
import { TermsBody, termsMetadata } from '@/components/pages/terms';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  return termsMetadata(locale, t);
}

export default async function Page({ params }: PageProps) {
  const { locale, t } = await localeContext(params);
  return <TermsBody locale={locale} t={t} />;
}
