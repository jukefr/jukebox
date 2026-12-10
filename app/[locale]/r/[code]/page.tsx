import type { Metadata } from 'next';

import { localeContext } from '@/lib/i18n/route';
import { RoomBody, roomMetadata } from '@/components/pages/room';

type RoomPageProps = {
  params: Promise<{ locale: string; code: string }>;
};

export async function generateMetadata({ params }: RoomPageProps): Promise<Metadata> {
  const { locale, t } = await localeContext(params);
  const { code } = await params;
  return roomMetadata(locale, t, code);
}

export default async function RoomPage({ params }: RoomPageProps) {
  const { locale, t } = await localeContext(params);
  const { code } = await params;
  return <RoomBody locale={locale} t={t} code={code} />;
}
